import {
	createSessionClient,
	type SessionClient,
	type StreamSocket,
} from "@superset/chat/client";
import {
	type ApprovalRequest,
	type Decision,
	type Envelope,
	isDeltaEnvelope,
	isDurableEnvelope,
	isKnownItem,
	type Turn,
} from "@superset/chat/protocol";
import { getHostServiceWsToken } from "renderer/lib/host-service-auth";
import { electronTrpcClient } from "renderer/lib/trpc-client";
import { chatTransportFor } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/ChatSession/hooks/useSessionClient";
import { create } from "zustand";
import {
	activeMembers,
	buildResearchPrompt,
	buildSummaryPrompt,
	buildTurnPrompt,
	checkNickname,
	MAX_MEMBERS,
	MIN_MEMBERS,
	needsResearch,
	parseMentions,
	pendingQuestion,
	promptTurn,
	type Room,
	type RoomMember,
	type RoomMessage,
	type RoomMode,
	researchTodo,
	shuffleRound,
	stripSelfPrefix,
	unspokenThisRound,
} from "./roomLogic";

/**
 * Runs discussions from the renderer: a module-level loop per room, so a
 * discussion keeps going while the user is on other pages.
 * ponytail: it stops when Paradev quits (rooms reopen paused, each
 * participant's host session is reused or re-briefed); moving the loop into
 * host-service would let it run with the app closed.
 */

/** Harnesses a participant can run on, and the mode that keeps it from editing. */
/**
 * Harnesses that can sit in a room, with the mode that makes them ask before
 * edits and commands (the room declines those; reads go through). Null: no
 * such mode — see UNGUARDED_HARNESSES.
 */
export const READ_ONLY_MODE: Record<string, string | null> = {
	"claude-acp": "default",
	"codex-acp": "read-only",
	"pdev-acp": "default",
	"pi-acp": null,
};

const SPEAK_TIMEOUT_MS = 15 * 60_000;
const PUSH_EVERY_MS = 250;
const SAVE_EVERY_MS = 400;
const READ_TOOLS = new Set(["read", "search", "think", "fetch"]);

type Live = { queue: string[]; speaking: string[] };

interface RoomsState {
	loaded: boolean;
	loadError: string | null;
	rooms: Record<string, Room>;
	/** Who speaks next and who is speaking right now; not saved. */
	live: Record<string, Live>;
}

export const useRoomsStore = create<RoomsState>(() => ({
	loaded: false,
	loadError: null,
	rooms: {},
	live: {},
}));

type HostResolver = (
	room: Pick<Room, "hostId" | "organizationId">,
) => string | null;
let resolveHost: HostResolver = () => null;

/** The page hands over how to reach a host; hooks own that knowledge. */
export function setHostResolver(fn: HostResolver) {
	resolveHost = fn;
}

const messageOf = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

// ------------------------------------------------------------------ state

const getRoom = (id: string): Room | undefined =>
	useRoomsStore.getState().rooms[id];

function requireRoom(id: string): Room {
	const room = getRoom(id);
	if (!room) throw new Error("这个讨论已经不存在了");
	return room;
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** At most one write per room every SAVE_EVERY_MS, always of the latest state. */
function scheduleSave(id: string) {
	if (saveTimers.has(id)) return;
	saveTimers.set(
		id,
		setTimeout(() => {
			saveTimers.delete(id);
			const room = getRoom(id);
			if (!room) return;
			electronTrpcClient.discussionRooms.save
				.mutate(room)
				.catch((error) => console.warn("[discussion-room] save failed", error));
		}, SAVE_EVERY_MS),
	);
}

function patchRoom(id: string, fn: (room: Room) => Room) {
	const room = getRoom(id);
	if (!room) return;
	const next = { ...fn(room), updatedAt: Date.now() };
	useRoomsStore.setState((s) => ({ rooms: { ...s.rooms, [id]: next } }));
	scheduleSave(id);
}

const setFields = (id: string, fields: Partial<Room>) =>
	patchRoom(id, (room) => ({ ...room, ...fields }));

function addMessage(
	id: string,
	fields: Pick<RoomMessage, "role" | "text"> & Partial<RoomMessage>,
): RoomMessage {
	const room = requireRoom(id);
	const message: RoomMessage = {
		id: crypto.randomUUID(),
		seq: (room.messages.at(-1)?.seq ?? 0) + 1,
		status: "done",
		round: room.round,
		createdAt: Date.now(),
		...fields,
	};
	patchRoom(id, (r) => ({ ...r, messages: [...r.messages, message] }));
	return message;
}

const system = (id: string, text: string) =>
	addMessage(id, { role: "system", text });

function patchMessage(
	id: string,
	messageId: string,
	fields: Partial<RoomMessage>,
) {
	patchRoom(id, (room) => ({
		...room,
		messages: room.messages.map((m) =>
			m.id === messageId ? { ...m, ...fields } : m,
		),
	}));
}

function patchMember(
	id: string,
	memberId: string,
	fields: Partial<RoomMember>,
) {
	patchRoom(id, (room) => ({
		...room,
		members: room.members.map((m) =>
			m.id === memberId ? { ...m, ...fields } : m,
		),
	}));
}

function requireMember(id: string, memberId: string): RoomMember {
	const member = requireRoom(id).members.find((m) => m.id === memberId);
	if (!member) throw new Error("没有这位参与者");
	return member;
}

// ------------------------------------------------------------------ runs

interface Speaking {
	memberId: string | null;
	client: SessionClient;
	turnId: string | null;
	finish(end: TurnEnd | null): void;
}

interface Run {
	queue: string[];
	/** The rest of the current random round. */
	plan: string[];
	/** Random mode: keep going round after round until the target. */
	auto: boolean;
	lastSpeaker: string | null;
	/** Bumped by every stop; a loop from an older generation just exits. */
	generation: number;
	looping: boolean;
	/** Usually one; everyone at once in the research phase. */
	speaking: Speaking[];
}

const runs = new Map<string, Run>();

function runOf(id: string): Run {
	let run = runs.get(id);
	if (!run) {
		run = {
			queue: [],
			plan: [],
			auto: false,
			lastSpeaker: null,
			generation: 0,
			looping: false,
			speaking: [],
		};
		runs.set(id, run);
	}
	return run;
}

function publishLive(id: string) {
	const run = runs.get(id);
	useRoomsStore.setState((s) => ({
		live: {
			...s.live,
			[id]: {
				queue: [...(run?.queue ?? [])],
				speaking: (run?.speaking ?? []).flatMap((sp) =>
					sp.memberId ? [sp.memberId] : [],
				),
			},
		},
	}));
}

function kick(id: string) {
	const run = runOf(id);
	if (run.looping) return;
	run.looping = true;
	const generation = ++run.generation;
	void loop(id, run, generation).finally(() => {
		if (run.generation === generation) run.looping = false;
		publishLive(id);
	});
}

async function loop(id: string, run: Run, generation: number) {
	const alive = () => run.generation === generation && Boolean(getRoom(id));
	try {
		while (alive()) {
			if (needsResearch(requireRoom(id))) {
				if (!(await research(id, run)) || !alive()) return;
				// Someone needs the moderator before the discussion can start.
				if (pendingQuestion(requireRoom(id))) {
					setFields(id, { status: "paused", pauseReason: "research" });
					return;
				}
				continue;
			}
			const room = requireRoom(id);
			const ids = activeMembers(room).map((m) => m.id);
			let next: string | null = null;
			while (run.queue.length > 0 && !next) {
				const candidate = run.queue.shift() as string;
				if (ids.includes(candidate)) next = candidate;
			}
			// Answering an @mention counts as their turn in this round.
			if (next) run.plan = run.plan.filter((x) => x !== next);
			if (!next && room.mode === "random" && run.auto) {
				run.plan = run.plan.filter((x) => ids.includes(x));
				if (run.plan.length === 0) {
					if (room.round >= room.roundsTarget) {
						run.auto = false;
						setFields(id, { status: "paused", pauseReason: "rounds" });
						system(
							id,
							`已经讨论了 ${room.round} 轮。继续讨论，还是请一位来总结？`,
						);
						return;
					}
					run.plan = shuffleRound(ids, run.lastSpeaker);
					setFields(id, { round: room.round + 1 });
					addMessage(id, {
						role: "round",
						text: `第 ${room.round + 1} 轮`,
						round: room.round + 1,
					});
				}
				next = run.plan.shift() ?? null;
			}
			publishLive(id);
			if (!next) {
				setFields(id, { status: "paused", pauseReason: "waiting" });
				return;
			}
			const status = await speak(id, run, next);
			if (!alive()) return;
			run.lastSpeaker = next;
			if (status === "error") {
				// Going on would only fail the same way for the next one.
				run.auto = false;
				setFields(id, { status: "paused", pauseReason: "error" });
				return;
			}
		}
	} catch (error) {
		if (!alive()) return;
		run.auto = false;
		system(id, `讨论出错，已暂停：${messageOf(error)}`);
		setFields(id, { status: "paused", pauseReason: "error" });
	}
}

// ------------------------------------------------------------------ host sessions

function requireHostUrl(room: Room): string {
	const url = resolveHost(room);
	if (!url)
		throw new Error("连不上这个工作区所在的主机，确认 Paradev 已经连上它再试");
	return url;
}

function wiringFor(hostUrl: string) {
	return {
		transport: chatTransportFor(hostUrl),
		streamBaseUrl: `${hostUrl}/chat-v3`,
		createSocket: (url: string): StreamSocket => {
			const wsUrl = new URL(url);
			wsUrl.protocol = wsUrl.protocol === "https:" ? "wss:" : "ws:";
			const token = getHostServiceWsToken(hostUrl);
			if (token) wsUrl.searchParams.set("token", token);
			return new WebSocket(wsUrl.toString());
		},
	};
}

async function openSession(
	room: Room,
	agent: Pick<RoomMember, "agentId" | "harness" | "modelId">,
): Promise<string> {
	const { transport } = wiringFor(requireHostUrl(room));
	const created = await transport.createSession({
		commandId: crypto.randomUUID(),
		workspaceId: room.workspaceId,
		harness: agent.harness,
		agentConfigId: agent.agentId,
		...(READ_ONLY_MODE[agent.harness]
			? { modeId: READ_ONLY_MODE[agent.harness] as string }
			: {}),
		...(agent.modelId ? { modelId: agent.modelId } : {}),
	});
	return created.sessionId;
}

function closeSession(room: Room, sessionId: string | null) {
	if (!sessionId) return;
	const url = resolveHost(room);
	if (!url) return;
	void wiringFor(url)
		.transport.closeSession({ sessionId })
		.catch(() => undefined);
}

/** The host no longer runs that session (restarted, closed): start over. */
function isGoneSession(error: unknown): boolean {
	const code = (error as { data?: { code?: string } } | null)?.data?.code;
	return code === "NOT_FOUND" || code === "CONFLICT";
}

interface TurnEnd {
	status: "done" | "error" | "interrupted";
	text: string;
	costUsd?: number;
	error?: string;
	/** A command the room refused to run for this speaker. */
	blocked?: string;
	/** The session's cumulative cost at the end, when it reports one. */
	sessionCostUsd?: number;
}

interface Prepared {
	sessionId: string;
	prompt: string;
	/** The session's cumulative cost before this turn (0 for a new session). */
	costBase: number;
}

/**
 * Sends one prompt and streams the reply into `messageId` until the turn ends.
 * Null when stopped. `prepare(fresh)` names the session and the prompt; fresh
 * means the old session is gone and the participant must be briefed again.
 */
async function runTurn(
	id: string,
	run: Run,
	messageId: string,
	memberId: string | null,
	prepare: (fresh: boolean) => Promise<Prepared>,
): Promise<TurnEnd | null> {
	// A stop bumps the generation; anything begun before it gives up.
	const generation = run.generation;
	const stopped = () => run.generation !== generation;
	let prepared = await prepare(false);
	if (stopped()) return null;
	const wiring = wiringFor(requireHostUrl(requireRoom(id)));
	for (let attempt = 0; ; attempt++) {
		const client = createSessionClient({
			sessionId: prepared.sessionId,
			...wiring,
		});
		const texts = new Map<string, string>(); // item id -> streamed text
		// Text deltas also stream reasoning; only agent messages are speech.
		const speechIds = new Set<string>();
		let sessionCost: number | undefined;
		const turnOf = new Map<string, string>(); // item id -> turn id
		const turns = new Map<string, Turn>(); // latest event per turn
		const kinds = new Map<string, string>(); // tool_call id -> tool kind
		let promptItemId: string | null = null;
		let usedTools = false;
		let blocked: string | undefined;
		let activity: string | undefined;
		let finish!: (end: TurnEnd | null) => void;
		const done = new Promise<TurnEnd | null>((resolve) => {
			finish = resolve;
		});
		const sp: Speaking = { memberId, client, turnId: null, finish };
		let turnKnown!: () => void;
		const known = new Promise<void>((resolve) => {
			turnKnown = resolve;
		});

		const ours = () =>
			[...texts]
				.filter(
					([itemId]) =>
						speechIds.has(itemId) &&
						sp.turnId &&
						turnOf.get(itemId) === sp.turnId,
				)
				.map(([, text]) => text.trim())
				.filter(Boolean);
		let pushTimer: ReturnType<typeof setTimeout> | undefined;
		const push = () => {
			pushTimer ??= setTimeout(() => {
				pushTimer = undefined;
				if (run.speaking.includes(sp))
					patchMessage(id, messageId, { text: ours().join("\n\n"), activity });
			}, PUSH_EVERY_MS);
		};
		const settle = () => {
			const { turnId, finished: turn } = promptTurn(
				promptItemId,
				turnOf,
				turns,
				sp.turnId,
			);
			sp.turnId = turnId;
			if (sp.turnId) turnKnown();
			if (!turn) return;
			const parts = ours();
			// After looking at files the last message is the speech; the ones
			// before it are "let me check…" narration.
			const text =
				(usedTools && parts.length > 1 ? parts.at(-1) : parts.join("\n\n")) ??
				"";
			finish({
				status:
					turn.status === "completed"
						? "done"
						: turn.status === "interrupted"
							? "interrupted"
							: "error",
				text,
				costUsd:
					turn.usage?.costUsd ??
					(sessionCost === undefined
						? undefined
						: Math.max(0, sessionCost - prepared.costBase)),
				error: turn.error?.message,
				blocked,
				sessionCostUsd: sessionCost,
			});
		};
		const onEnvelope = (envelope: Envelope) => {
			if (isDurableEnvelope(envelope)) {
				const event = envelope.event;
				if (event.type === "turn") {
					turns.set(event.turn.id, event.turn);
					// The session is ours alone, so its running total is ours too.
					const total = event.turn.sessionUsage?.costUsd;
					if (typeof total === "number")
						sessionCost = Math.max(sessionCost ?? 0, total);
				} else if (event.type === "item") {
					turnOf.set(event.item.id, event.turnId);
					if (!isKnownItem(event.item)) return;
					const item = event.item;
					const current = sp.turnId !== null && event.turnId === sp.turnId;
					if (item.kind === "agent_message" && !item.parentItemId) {
						speechIds.add(item.id);
						if (item.text.length >= (texts.get(item.id)?.length ?? 0))
							texts.set(item.id, item.text);
					} else if (item.kind === "tool_call" && current) {
						usedTools = true;
						activity =
							item.status === "running" ? `正在查看：${item.title}` : undefined;
					} else if (
						item.kind === "approval_request" &&
						item.status === "pending"
					) {
						// The session is ours alone, so any pending ask is this participant's.
						const decision = approvalDecision(item, kinds);
						if (!item.form && !isAllowed(item, decision)) blocked = item.title;
						void client
							.respondToApproval(item.id, decision)
							.catch(() => undefined);
					}
					if (item.kind === "tool_call") kinds.set(item.id, item.toolKind);
				}
			} else if (isDeltaEnvelope(envelope) && envelope.delta.type === "text") {
				const { itemId, append, parentItemId } = envelope.delta;
				if (!parentItemId)
					texts.set(itemId, (texts.get(itemId) ?? "") + append);
			}
			settle();
			push();
		};
		const stream = client.subscribe({ deltas: ["text"], onEnvelope });
		run.speaking.push(sp);
		publishLive(id);
		const timer = setTimeout(() => {
			if (sp.turnId) void client.cancelTurn(sp.turnId).catch(() => undefined);
			finish({
				status: "error",
				text: ours().join("\n\n"),
				error: "发言超时（15 分钟）",
			});
		}, SPEAK_TIMEOUT_MS);
		try {
			try {
				const sent = await client.prompt({
					content: [{ type: "text", text: prepared.prompt }],
					clientId: crypto.randomUUID(),
				});
				promptItemId = sent.itemId;
				settle();
			} catch (error) {
				if (stopped()) return null;
				if (attempt === 0 && memberId && isGoneSession(error)) {
					prepared = await prepare(true);
					if (stopped()) return null;
					continue;
				}
				throw error;
			}
			const end = await done;
			if (end === null && !sp.turnId) {
				// Stopped before the host named the turn: wait a moment for it, then cancel.
				await Promise.race([known, new Promise((r) => setTimeout(r, 3000))]);
				if (sp.turnId) void client.cancelTurn(sp.turnId).catch(() => undefined);
			}
			return end;
		} finally {
			clearTimeout(timer);
			clearTimeout(pushTimer);
			stream.close();
			client.close();
			run.speaking = run.speaking.filter((x) => x !== sp);
			publishLive(id);
		}
	}
}

/** Participants only read: let reads through, turn down edits, commands and questions. */
function approvalDecision(
	item: ApprovalRequest,
	kinds: Map<string, string>,
): Decision {
	const options = item.options ?? [];
	if (item.form) return { type: "cancel" };
	const read = item.targetItemId
		? READ_TOOLS.has(kinds.get(item.targetItemId) ?? "")
		: false;
	const pick = options.find((o) =>
		read ? o.kind === "allow_once" : o.kind === "reject_once",
	);
	if (pick) return { type: "option", optionId: pick.optionId };
	return { type: read ? "accept" : "decline" };
}

function isAllowed(item: ApprovalRequest, decision: Decision): boolean {
	if (decision.type === "accept") return true;
	if (decision.type !== "option") return false;
	const kind = item.options?.find(
		(o) => o.optionId === decision.optionId,
	)?.kind;
	return kind === "allow_once" || kind === "allow_always";
}

function finishMessage(
	id: string,
	messageId: string,
	end: TurnEnd | null,
	nickname: string | null,
) {
	const message = getRoom(id)?.messages.find((m) => m.id === messageId);
	if (!message || message.status !== "streaming") return;
	if (!end) {
		patchMessage(id, messageId, { status: "interrupted", activity: undefined });
		return;
	}
	let text = nickname ? stripSelfPrefix(end.text, nickname) : end.text.trim();
	if (end.status === "done" && !text) text = "（没有发言）";
	patchMessage(id, messageId, {
		text: text || message.text,
		status: end.status,
		activity: undefined,
		error: end.status === "error" ? (end.error ?? "发言失败") : undefined,
		costUsd: end.costUsd,
	});
	const cost = end.costUsd;
	if (cost)
		patchRoom(id, (room) => ({ ...room, costUsd: room.costUsd + cost }));
}

/**
 * Everyone who still owes a brief researches at once. False when stopped
 * part way; the briefs already done are kept and not asked for again.
 */
async function research(id: string, run: Run): Promise<boolean> {
	const generation = run.generation;
	const room = requireRoom(id);
	const marker =
		room.messages.find((m) => m.role === "round" && m.round === 0) ??
		addMessage(id, { role: "round", text: "调研阶段", round: 0 });
	const todo = researchTodo(room);
	const ends = await Promise.all(
		todo.map((memberId) => speak(id, run, memberId, { seen: marker.seq })),
	);
	if (run.generation !== generation || !getRoom(id)) return false;
	for (const [i, end] of ends.entries()) {
		const member = getRoom(id)?.members.find((m) => m.id === todo[i]);
		if (end === "error" && member)
			system(id, `「${member.nickname}」的调研没有完成，Ta 会直接参与讨论`);
	}
	setFields(id, { researchDone: true });
	return true;
}

async function speak(
	id: string,
	run: Run,
	memberId: string,
	/** A research-phase brief; `seen` is where the phase began. */
	research?: { seen: number },
): Promise<TurnEnd["status"] | "stopped"> {
	const member = requireMember(id, memberId);
	const message = addMessage(id, {
		role: "member",
		memberId,
		label: member.nickname,
		text: "",
		status: "streaming",
		...(research ? { kind: "research" as const } : {}),
	});
	try {
		const end = await runTurn(id, run, message.id, memberId, async (fresh) => {
			let m = requireMember(id, memberId);
			if (fresh || !m.sessionId) {
				const sessionId = await openSession(requireRoom(id), m);
				patchMember(id, memberId, {
					sessionId,
					seenSeq: 0,
					introDone: false,
					sessionCostUsd: 0,
				});
				m = requireMember(id, memberId);
			}
			const room = requireRoom(id);
			const prompt = research
				? buildResearchPrompt(room, m)
				: buildTurnPrompt(room, m);
			patchMember(id, memberId, {
				// After research it has seen nothing of the others' briefs yet.
				seenSeq: research ? research.seen : message.seq - 1,
				introDone: true,
			});
			return {
				sessionId: m.sessionId as string,
				prompt,
				costBase: m.sessionCostUsd ?? 0,
			};
		});
		if (end?.sessionCostUsd !== undefined)
			patchMember(id, memberId, { sessionCostUsd: end.sessionCostUsd });
		finishMessage(id, message.id, end, member.nickname);
		// Codex ends its whole turn when a command is refused; say why the
		// speech is empty instead of leaving a bare "interrupted".
		if (end?.blocked && end.status !== "done" && !end.text.trim())
			system(
				id,
				`「${member.nickname}」想运行命令被拦下了（${end.blocked.split("\n")[0]?.slice(0, 60)}），这一轮没有发言`,
			);
		return end?.status ?? "stopped";
	} catch (error) {
		finishMessage(
			id,
			message.id,
			{ status: "error", text: "", error: messageOf(error) },
			null,
		);
		return "error";
	}
}

// ------------------------------------------------------------------ actions

let loading: Promise<void> | null = null;

/** Once per app run: rooms that were mid-discussion come back paused. */
export function loadRooms(): Promise<void> {
	loading ??= electronTrpcClient.discussionRooms.list
		.query()
		.then((list) => {
			const rooms: Record<string, Room> = {};
			const interrupted: string[] = [];
			for (const raw of list as Room[]) {
				let room = raw;
				if (room.status === "running" || room.status === "summarizing") {
					room = {
						...room,
						status: "paused",
						pauseReason: "restart",
						messages: room.messages.map((m) =>
							m.status === "streaming"
								? { ...m, status: "interrupted", activity: undefined }
								: m,
						),
					};
					interrupted.push(room.id);
				}
				rooms[room.id] = room;
			}
			useRoomsStore.setState({ loaded: true, loadError: null, rooms });
			for (const id of interrupted) scheduleSave(id);
		})
		.catch((error) => {
			loading = null;
			useRoomsStore.setState({ loaded: true, loadError: messageOf(error) });
		});
	return loading;
}

export type NewMember = Pick<
	RoomMember,
	"nickname" | "agentId" | "agentLabel" | "harness" | "modelId" | "modelLabel"
>;

export interface NewRoom {
	topic: string;
	workspaceId: string;
	hostId: string;
	organizationId: string;
	workspaceLabel: string;
	mode: RoomMode;
	roundsTarget: number;
	researchFirst: boolean;
	members: NewMember[];
}

function newMember(m: NewMember, color: number): RoomMember {
	return {
		...m,
		id: crypto.randomUUID(),
		color,
		sessionId: null,
		seenSeq: 0,
		introDone: false,
		removed: false,
	};
}

export function createRoom(input: NewRoom, start: boolean): string {
	const topic = input.topic.trim();
	if (!topic) throw new Error("请填写讨论话题");
	if (input.members.length < MIN_MEMBERS || input.members.length > MAX_MEMBERS)
		throw new Error(`参与者需要 ${MIN_MEMBERS} 到 ${MAX_MEMBERS} 位`);
	const taken: string[] = [];
	const members = input.members.map((m, i) => {
		const nickname = checkNickname(m.nickname, taken);
		taken.push(nickname);
		return newMember({ ...m, nickname }, i);
	});
	const now = Date.now();
	const room: Room = {
		id: crypto.randomUUID(),
		topic,
		workspaceId: input.workspaceId,
		hostId: input.hostId,
		organizationId: input.organizationId,
		workspaceLabel: input.workspaceLabel,
		mode: input.mode,
		status: "idle",
		pauseReason: null,
		round: 0,
		roundsTarget: Math.max(1, Math.min(20, Math.round(input.roundsTarget))),
		costUsd: 0,
		researchFirst: input.researchFirst,
		members,
		messages: [],
		createdAt: now,
		updatedAt: now,
	};
	useRoomsStore.setState((s) => ({ rooms: { ...s.rooms, [room.id]: room } }));
	scheduleSave(room.id);
	if (start) startRounds(room.id);
	return room.id;
}

export function updateRoom(
	id: string,
	fields: { topic?: string; mode?: RoomMode },
) {
	const room = requireRoom(id);
	if (fields.topic !== undefined) {
		const topic = fields.topic.trim();
		if (!topic) throw new Error("话题不能为空");
		if (topic !== room.topic) {
			setFields(id, { topic });
			system(id, `话题改为：${topic}`);
		}
	}
	if (fields.mode && fields.mode !== room.mode) {
		const run = runOf(id);
		run.plan = [];
		run.auto = false;
		setFields(id, { mode: fields.mode });
	}
}

export async function deleteRoom(id: string) {
	const room = requireRoom(id);
	await stopRoom(id);
	for (const m of room.members) closeSession(room, m.sessionId);
	runs.delete(id);
	clearTimeout(saveTimers.get(id));
	saveTimers.delete(id);
	useRoomsStore.setState((s) => {
		const { [id]: _gone, ...rooms } = s.rooms;
		const { [id]: _live, ...live } = s.live;
		return { rooms, live };
	});
	await electronTrpcClient.discussionRooms.delete.mutate({ id });
}

export function addMember(id: string, m: NewMember) {
	const room = requireRoom(id);
	const members = activeMembers(room);
	if (members.length >= MAX_MEMBERS)
		throw new Error(`最多 ${MAX_MEMBERS} 位参与者`);
	const nickname = checkNickname(
		m.nickname,
		members.map((x) => x.nickname),
	);
	const used = new Set(room.members.map((x) => x.color));
	const color =
		[0, 1, 2, 3, 4, 5, 6, 7].find((c) => !used.has(c)) ?? room.members.length;
	patchRoom(id, (r) => ({
		...r,
		members: [...r.members, newMember({ ...m, nickname }, color)],
	}));
	system(id, `「${nickname}」加入了讨论`);
}

export function renameMember(id: string, memberId: string, raw: string) {
	const room = requireRoom(id);
	const member = requireMember(id, memberId);
	const nickname = checkNickname(
		raw,
		activeMembers(room)
			.filter((m) => m.id !== memberId)
			.map((m) => m.nickname),
	);
	if (nickname === member.nickname) return;
	patchRoom(id, (r) => ({
		...r,
		members: r.members.map((m) => (m.id === memberId ? { ...m, nickname } : m)),
		messages: r.messages.map((m) =>
			m.memberId === memberId ? { ...m, label: nickname } : m,
		),
	}));
	system(id, `「${member.nickname}」改名为「${nickname}」`);
}

export function removeMember(id: string, memberId: string) {
	const room = requireRoom(id);
	if (activeMembers(room).length <= MIN_MEMBERS)
		throw new Error(`至少要留 ${MIN_MEMBERS} 位参与者`);
	const run = runOf(id);
	if (run.speaking.some((sp) => sp.memberId === memberId))
		throw new Error("Ta 正在发言，先停止讨论再移出");
	const member = requireMember(id, memberId);
	run.queue = run.queue.filter((x) => x !== memberId);
	run.plan = run.plan.filter((x) => x !== memberId);
	patchMember(id, memberId, { removed: true, sessionId: null });
	closeSession(room, member.sessionId);
	system(id, `「${member.nickname}」离开了讨论`);
	publishLive(id);
}

/** Random: N more rounds (default: up to the target, or 3 more once reached). Manual: everyone once. */
export function startRounds(id: string, rounds?: number) {
	const room = requireRoom(id);
	if (room.status === "summarizing") throw new Error("正在写总结，请稍等");
	const run = runOf(id);
	if (room.mode === "random") {
		const target = rounds
			? room.round + rounds
			: room.round >= room.roundsTarget
				? room.round + 3
				: room.roundsTarget;
		run.auto = true;
		if (run.plan.length === 0 && room.round > 0)
			run.plan = unspokenThisRound(room);
		setFields(id, {
			roundsTarget: target,
			status: "running",
			pauseReason: null,
		});
	} else {
		for (const m of activeMembers(room))
			if (!run.queue.includes(m.id)) run.queue.push(m.id);
		setFields(id, { status: "running", pauseReason: null });
	}
	kick(id);
}

/** A failed speech again, then the rest of its round as before the failure. */
export function retrySpeaker(id: string, memberId: string) {
	const room = requireRoom(id);
	const run = runOf(id);
	if (room.mode === "random" && room.round > 0) {
		if (run.plan.length === 0) run.plan = unspokenThisRound(room);
		run.auto = true;
	}
	speakNow(id, memberId);
}

export function speakNow(id: string, memberId: string) {
	const room = requireRoom(id);
	if (room.status === "summarizing") throw new Error("正在写总结，请稍等");
	requireMember(id, memberId);
	const run = runOf(id);
	run.queue = [memberId, ...run.queue.filter((x) => x !== memberId)];
	setFields(id, { status: "running", pauseReason: null });
	publishLive(id);
	kick(id);
}

/** The moderator speaks; "@nickname" puts those participants next. */
export function postMessage(id: string, raw: string) {
	const room = requireRoom(id);
	const text = raw.trim();
	if (!text) return;
	addMessage(id, { role: "user", text });
	const mentioned = parseMentions(text, activeMembers(room));
	if (mentioned.length === 0 || room.status === "summarizing") return;
	const run = runOf(id);
	run.queue = [
		...mentioned,
		...run.queue.filter((x) => !mentioned.includes(x)),
	];
	setFields(id, { status: "running", pauseReason: null });
	publishLive(id);
	kick(id);
}

export async function stopRoom(id: string) {
	const run = runs.get(id);
	if (run) {
		run.auto = false;
		run.queue = [];
		run.generation++;
		run.looping = false;
		const speaking = run.speaking;
		run.speaking = [];
		for (const sp of speaking) {
			if (sp.turnId)
				void sp.client.cancelTurn(sp.turnId).catch(() => undefined);
			sp.finish(null);
		}
	}
	const room = getRoom(id);
	if (room && (room.status === "running" || room.status === "summarizing"))
		setFields(id, { status: "paused", pauseReason: "stopped" });
	publishLive(id);
}

/** A fresh session of that participant's agent reads the whole record and sums it up. */
export function summarize(id: string, memberId: string) {
	const room = requireRoom(id);
	const run = runOf(id);
	if (run.looping || room.status === "running" || room.status === "summarizing")
		throw new Error("讨论还在进行，先停止再总结");
	if (!room.messages.some((m) => m.role === "member" && m.text.trim()))
		throw new Error("还没有人发言，没什么可总结的");
	const member = requireMember(id, memberId);
	const generation = ++run.generation;
	run.looping = true;
	setFields(id, { status: "summarizing", pauseReason: null });
	const message = addMessage(id, {
		role: "summary",
		label: member.nickname,
		text: "",
		status: "streaming",
	});
	let sessionId: string | null = null;
	void (async () => {
		try {
			const end = await runTurn(id, run, message.id, null, async () => {
				sessionId = await openSession(requireRoom(id), member);
				return {
					sessionId,
					prompt: buildSummaryPrompt(requireRoom(id)),
					costBase: 0,
				};
			});
			finishMessage(id, message.id, end, null);
		} catch (error) {
			finishMessage(
				id,
				message.id,
				{ status: "error", text: "", error: messageOf(error) },
				null,
			);
		} finally {
			const latest = getRoom(id);
			if (latest) closeSession(latest, sessionId);
			if (run.generation === generation) {
				run.looping = false;
				if (getRoom(id)?.status === "summarizing")
					setFields(id, { status: "paused", pauseReason: "summary" });
			}
			publishLive(id);
		}
	})();
}
