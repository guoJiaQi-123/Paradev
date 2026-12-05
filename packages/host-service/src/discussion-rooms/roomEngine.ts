import { randomUUID } from "node:crypto";
import {
	mkdir,
	readdir,
	readFile,
	rename,
	rm,
	writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import {
	type ApprovalRequest,
	type Decision,
	type Envelope,
	isDeltaEnvelope,
	isDurableEnvelope,
	isKnownItem,
	type Turn,
} from "@superset/chat/protocol";
import type { ChatRuntime } from "@superset/chat-runtime";
import {
	activeMembers,
	applyStances,
	buildResearchPrompt,
	buildSummaryPrompt,
	buildTurnPrompt,
	checkNickname,
	FULL_ACCESS_MODE,
	isParallel,
	MAX_MEMBERS,
	MIN_MEMBERS,
	MODERATOR,
	needsResearch,
	parseMentions,
	pendingQuestion,
	promptTurn,
	type Room,
	type RoomMember,
	type RoomMessage,
	type RoomMode,
	researchTodo,
	roundConverged,
	shuffleRound,
	splitStances,
	stripSelfPrefix,
	type TurnOrder,
	unspokenThisRound,
} from "./roomLogic";

/**
 * Runs discussions inside host-service, next to the participants' chat
 * sessions, so a discussion goes on with the app closed. Rooms are one JSON
 * file each under `dir`. When the host restarts, rooms that were running
 * carry on: each participant's session is brought back with its memory.
 *
 * ponytail: every watch returns the whole selected room; send message deltas
 * if rooms grow past a few hundred KB.
 */

/** A turn with no news from the agent for this long is given up on. */
const SPEAK_TIMEOUT_MS = 15 * 60_000;
const SAVE_EVERY_MS = 400;
/** Changes are announced to watchers at most this often. */
const NOTIFY_EVERY_MS = 200;
const WATCH_WAIT_MS = 25_000;

export type Live = { queue: string[]; speaking: string[] };
export type RoomListEntry = Omit<Room, "messages" | "issues"> & {
	lastActivityAt: number;
	/** The last thing said, for the list. */
	preview: string;
	/** A participant is waiting for the moderator. */
	asking: boolean;
};
export interface WatchResult {
	version: number;
	rooms: RoomListEntry[];
	room: Room | null;
	live: Record<string, Live>;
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
	turnOrder: TurnOrder;
	roundsTarget: number;
	researchFirst: boolean;
	members: NewMember[];
}

export interface RoomEngineOptions {
	chat: () => ChatRuntime;
	/** The worktree a workspace's sessions run in. */
	resolveCwd: (workspaceId: string) => string;
	dir: string;
	/** A running room paused or finished, for whoever wants to hear about it. */
	onStopped?: (room: Room) => void;
}

export type RoomEngine = ReturnType<typeof createRoomEngine>;

interface TurnEnd {
	status: "done" | "error" | "interrupted";
	text: string;
	costUsd?: number;
	error?: string;
	/** The session's cumulative cost at the end, when it reports one. */
	sessionCostUsd?: number;
}

interface Prepared {
	sessionId: string;
	prompt: string;
	/** The session's cumulative cost before this turn (0 for a new session). */
	costBase: number;
}

interface Speaking {
	memberId: string | null;
	sessionId: string;
	turnId: string | null;
	finish(end: TurnEnd | null): void;
}

interface Run {
	queue: string[];
	/** The rest of the current round. */
	plan: string[];
	/** Random mode: keep going round after round until the target. */
	auto: boolean;
	lastSpeaker: string | null;
	/** Bumped by every stop; a loop from an older generation just exits. */
	generation: number;
	looping: boolean;
	speaking: Speaking[];
}

const messageOf = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

/** Participants have full access: say yes to anything; questions go to the moderator in words. */
function approvalDecision(item: ApprovalRequest): Decision {
	if (item.form) return { type: "cancel" };
	const pick =
		item.options?.find((o) => o.kind === "allow_once") ??
		item.options?.find((o) => o.kind === "allow_always");
	return pick
		? { type: "option", optionId: pick.optionId }
		: { type: "accept" };
}

export function createRoomEngine(options: RoomEngineOptions) {
	const rooms = new Map<string, Room>();
	const runs = new Map<string, Run>();
	let loading: Promise<void> | null = null;

	// -------------------------------------------------------------- watchers

	let version = 0;
	const waiters = new Set<() => void>();
	let notifying = false;
	function changed() {
		version++;
		if (notifying) return;
		notifying = true;
		setTimeout(() => {
			notifying = false;
			for (const wake of [...waiters]) wake();
		}, NOTIFY_EVERY_MS);
	}

	function liveOf(id: string): Live {
		const run = runs.get(id);
		return {
			queue: [...(run?.queue ?? [])],
			speaking: (run?.speaking ?? []).flatMap((sp) =>
				sp.memberId ? [sp.memberId] : [],
			),
		};
	}

	function listEntry(room: Room): RoomListEntry {
		const { messages, issues: _issues, ...rest } = room;
		const last = [...messages]
			.reverse()
			.find((m) => m.role !== "round" && m.role !== "system" && m.text.trim());
		return {
			...rest,
			lastActivityAt: messages.at(-1)?.createdAt ?? room.createdAt,
			preview: last
				? `${last.role === "user" ? MODERATOR : last.label}：${last.text.replace(/\s+/g, " ").slice(0, 120)}`
				: "",
			asking: pendingQuestion(room) !== null,
		};
	}

	function snapshot(roomId: string | null): WatchResult {
		const list = [...rooms.values()].map(listEntry);
		return {
			version,
			rooms: list,
			room: (roomId && rooms.get(roomId)) || null,
			live: Object.fromEntries(list.map((r) => [r.id, liveOf(r.id)])),
		};
	}

	/** Answers once something changed since `since`, or after a while regardless. */
	async function watch(
		since: number,
		roomId: string | null,
		signal?: AbortSignal,
	): Promise<WatchResult> {
		await load();
		if (version <= since && !signal?.aborted) {
			await new Promise<void>((resolve) => {
				const done = () => {
					clearTimeout(timer);
					waiters.delete(done);
					signal?.removeEventListener("abort", done);
					resolve();
				};
				const timer = setTimeout(done, WATCH_WAIT_MS);
				waiters.add(done);
				signal?.addEventListener("abort", done);
			});
		}
		return snapshot(roomId);
	}

	// -------------------------------------------------------------- storage

	const fileOf = (id: string) => join(options.dir, `${id}.json`);
	const chains = new Map<string, Promise<unknown>>();
	/** One file operation per room at a time, so a late save can't bring back a deleted room. */
	function serial(id: string, fn: () => Promise<unknown>) {
		const next = (chains.get(id) ?? Promise.resolve())
			.catch(() => undefined)
			.then(fn)
			.catch((error) =>
				console.warn("[discussion-rooms] write failed", id, messageOf(error)),
			);
		chains.set(id, next);
		void next.finally(() => {
			if (chains.get(id) === next) chains.delete(id);
		});
		return next;
	}

	const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
	/** At most one write per room every SAVE_EVERY_MS, always of the latest state. */
	function scheduleSave(id: string) {
		if (saveTimers.has(id)) return;
		saveTimers.set(
			id,
			setTimeout(() => {
				saveTimers.delete(id);
				const room = rooms.get(id);
				if (!room) return;
				void serial(id, async () => {
					await mkdir(options.dir, { recursive: true });
					// Write then rename, so a crash mid-write never leaves half a room.
					const tmp = `${fileOf(id)}.tmp`;
					await writeFile(tmp, JSON.stringify(room));
					await rename(tmp, fileOf(id));
				});
			}, SAVE_EVERY_MS),
		);
	}

	/** Rooms that were mid-discussion when the host stopped carry on. */
	function load(): Promise<void> {
		loading ??= (async () => {
			await mkdir(options.dir, { recursive: true });
			const names = (await readdir(options.dir)).filter((n) =>
				n.endsWith(".json"),
			);
			const carryOn: string[] = [];
			for (const name of names) {
				const room = await readFile(join(options.dir, name), "utf8")
					.then((text) => JSON.parse(text) as Room)
					.catch(() => null);
				if (!room?.id) continue;
				const wasRunning = room.status === "running";
				rooms.set(room.id, settleStranded(room));
				if (wasRunning) carryOn.push(room.id);
			}
			changed();
			for (const id of carryOn) resumeRoom(id);
		})().catch((error) => {
			loading = null;
			throw error;
		});
		return loading;
	}

	/** A room as it must look with nothing running: cut-off speeches marked. */
	function settleStranded(room: Room): Room {
		if (room.status !== "running" && room.status !== "summarizing") return room;
		return {
			...room,
			status: "paused",
			pauseReason: "restart",
			messages: room.messages.map((m) =>
				m.status === "streaming"
					? { ...m, status: "interrupted", activity: undefined }
					: m,
			),
		};
	}

	// -------------------------------------------------------------- state

	function requireRoom(id: string): Room {
		const room = rooms.get(id);
		if (!room) throw new Error("这个讨论已经不存在了");
		return room;
	}

	function patchRoom(id: string, fn: (room: Room) => Room) {
		const room = rooms.get(id);
		if (!room) return;
		rooms.set(id, { ...fn(room), updatedAt: Date.now() });
		scheduleSave(id);
		changed();
	}

	const setFields = (id: string, fields: Partial<Room>) => {
		const before = rooms.get(id)?.status;
		const result = patchRoom(id, (room) => ({ ...room, ...fields }));
		const room = rooms.get(id);
		if (
			room?.status === "paused" &&
			(before === "running" || before === "summarizing")
		) {
			options.onStopped?.(room);
		}
		return result;
	};

	function addMessage(
		id: string,
		fields: Pick<RoomMessage, "role" | "text"> & Partial<RoomMessage>,
	): RoomMessage {
		const room = requireRoom(id);
		const message: RoomMessage = {
			id: randomUUID(),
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

	function kick(id: string) {
		const run = runOf(id);
		if (run.looping) return;
		run.looping = true;
		const generation = ++run.generation;
		void loop(id, run, generation).finally(() => {
			if (run.generation === generation) run.looping = false;
			changed();
		});
	}

	function pause(id: string, run: Run, reason: Room["pauseReason"]) {
		run.auto = false;
		setFields(id, { status: "paused", pauseReason: reason });
	}

	async function loop(id: string, run: Run, generation: number) {
		const alive = () => run.generation === generation && rooms.has(id);
		try {
			while (alive()) {
				if (needsResearch(requireRoom(id))) {
					if (!(await research(id, run)) || !alive()) return;
					// Someone needs the moderator before the discussion can start.
					if (pendingQuestion(requireRoom(id)))
						return pause(id, run, "research");
					continue;
				}
				const room = requireRoom(id);
				const ids = activeMembers(room).map((m) => m.id);
				// Someone @mentioned or picked by hand speaks first, on their own.
				let next: string | null = null;
				while (run.queue.length > 0 && !next) {
					const candidate = run.queue.shift() as string;
					if (ids.includes(candidate)) next = candidate;
				}
				if (next) {
					run.plan = run.plan.filter((x) => x !== next);
					changed();
					await speak(id, run, next);
					if (!alive()) return;
					run.lastSpeaker = next;
					continue;
				}
				if (room.mode !== "random" || !run.auto)
					return pause(id, run, "waiting");
				run.plan = run.plan.filter((x) => ids.includes(x));
				if (run.plan.length === 0) {
					if (room.round > 0 && roundConverged(room, room.round)) {
						pause(id, run, "converged");
						system(id, "这一轮没有新的分歧了，可以请一位来总结");
						return;
					}
					if (room.round >= room.roundsTarget) {
						pause(id, run, "rounds");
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
				if (isParallel(requireRoom(id))) {
					if (!(await parallelRound(id, run))) return;
				} else if (!(await nextInTurn(id, run))) return;
			}
		} catch (error) {
			if (!alive()) return;
			system(id, `讨论出错，已暂停：${messageOf(error)}`);
			pause(id, run, "error");
		}
	}

	/** Everyone left in the round answers the record as it stood when the round began. */
	async function parallelRound(id: string, run: Run): Promise<boolean> {
		const generation = run.generation;
		const room = requireRoom(id);
		const marker = [...room.messages]
			.reverse()
			.find((m) => m.role === "round" && m.round === room.round);
		const batch = run.plan;
		run.plan = [];
		const ends = await Promise.all(
			batch.map((memberId) =>
				speak(id, run, memberId, { cutoff: marker?.seq }),
			),
		);
		if (run.generation !== generation || !rooms.has(id)) return false;
		const failed = batch.filter((_, i) => ends[i] === "error");
		if (failed.length > 0 && failed.length === batch.length) {
			pause(id, run, "error");
			system(id, "这一轮所有人都发言失败了，讨论先暂停");
			return false;
		}
		for (const memberId of failed) skipped(id, memberId);
		return true;
	}

	/** One speaker from the round's order; a failure is skipped, unless everyone fails in a row. */
	async function nextInTurn(id: string, run: Run): Promise<boolean> {
		const next = run.plan.shift();
		if (!next) return true;
		changed();
		const status = await speak(id, run, next);
		if (!rooms.has(id)) return false;
		run.lastSpeaker = next;
		if (status !== "error") return true;
		const room = requireRoom(id);
		const recent = room.messages
			.filter((m) => m.role === "member" && m.kind !== "research")
			.slice(-activeMembers(room).length);
		if (
			recent.length >= activeMembers(room).length &&
			recent.every((m) => m.status === "error")
		) {
			pause(id, run, "error");
			system(id, "连续几位都发言失败了，讨论先暂停");
			return false;
		}
		skipped(id, next);
		return true;
	}

	function skipped(id: string, memberId: string) {
		const member = requireMember(id, memberId);
		system(
			id,
			`「${member.nickname}」这次发言失败，先跳过；可以在那条消息上点重试`,
		);
	}

	// -------------------------------------------------------------- sessions

	function openSession(
		room: Room,
		agent: Pick<RoomMember, "agentId" | "harness" | "modelId">,
	): string {
		const modeId = FULL_ACCESS_MODE[agent.harness];
		const created = options.chat().commands.createSession({
			commandId: randomUUID(),
			harness: agent.harness,
			agentConfigId: agent.agentId,
			scopeId: room.workspaceId,
			cwd: options.resolveCwd(room.workspaceId),
			interactive: true,
			...(modeId ? { modeId } : {}),
			...(agent.modelId ? { modelId: agent.modelId } : {}),
		});
		return created.sessionId;
	}

	/**
	 * The participant's session ready to take a prompt. A session the host
	 * lost (it restarted) comes back with its memory; false when it can't.
	 */
	function revive(room: Room, member: RoomMember): boolean {
		if (!member.sessionId) return false;
		const chat = options.chat();
		const info = chat.commands.getSession({ sessionId: member.sessionId });
		if (!info.session) return false;
		if (!info.live) {
			const harnessSessionId = info.session.harnessSessionId;
			if (!harnessSessionId) return false;
			try {
				chat.commands.continueSession({
					sessionId: member.sessionId,
					cwd: options.resolveCwd(room.workspaceId),
					harnessSessionId,
					agentConfigId: member.agentId,
				});
			} catch (error) {
				console.warn(
					"[discussion-rooms] could not bring a session back",
					messageOf(error),
				);
				return false;
			}
		}
		// Sessions opened before rooms had full access are switched over too.
		const modeId = FULL_ACCESS_MODE[member.harness];
		if (modeId) {
			try {
				chat.commands.setMode({
					commandId: randomUUID(),
					sessionId: member.sessionId,
					modeId,
				});
			} catch {
				// Not ready for it yet; the next turn tries again.
			}
		}
		return true;
	}

	function closeSession(sessionId: string | null) {
		if (!sessionId) return;
		void options
			.chat()
			.commands.closeSession({ sessionId })
			.catch(() => undefined);
	}

	/**
	 * Sends one prompt and streams the reply into `messageId` until the turn
	 * ends. Null when stopped.
	 */
	async function runTurn(
		id: string,
		run: Run,
		messageId: string,
		memberId: string | null,
		prepare: () => Promise<Prepared> | Prepared,
	): Promise<TurnEnd | null> {
		// A stop bumps the generation; anything begun before it gives up.
		const generation = run.generation;
		const prepared = await prepare();
		if (run.generation !== generation) return null;
		const chat = options.chat();
		const { sessionId } = prepared;
		const texts = new Map<string, string>(); // item id -> streamed text
		// Text deltas also stream reasoning; only agent messages are speech.
		const speechIds = new Set<string>();
		let sessionCost: number | undefined;
		const turnOf = new Map<string, string>(); // item id -> turn id
		const turns = new Map<string, Turn>(); // latest event per turn
		let promptItemId: string | null = null;
		let usedTools = false;
		let activity: string | undefined;
		let finish!: (end: TurnEnd | null) => void;
		const done = new Promise<TurnEnd | null>((resolve) => {
			finish = resolve;
		});
		const sp: Speaking = { memberId, sessionId, turnId: null, finish };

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
					patchMessage(id, messageId, {
						text: ours().join("\n\n"),
						activity,
					});
			}, 250);
		};
		const settle = () => {
			const { turnId, finished: turn } = promptTurn(
				promptItemId,
				turnOf,
				turns,
				sp.turnId,
			);
			sp.turnId = turnId;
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
				sessionCostUsd: sessionCost,
			});
		};
		let timer: ReturnType<typeof setTimeout> | undefined;
		const cancel = () => {
			if (!sp.turnId) return;
			try {
				chat.commands.cancelTurn({
					commandId: randomUUID(),
					sessionId,
					turnId: sp.turnId,
				});
			} catch {
				// Already over.
			}
		};
		const idle = () => {
			clearTimeout(timer);
			timer = setTimeout(() => {
				cancel();
				finish({
					status: "error",
					text: ours().join("\n\n"),
					error: "超时：15 分钟没有任何进展",
				});
			}, SPEAK_TIMEOUT_MS);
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
						try {
							chat.commands.respondToApproval({
								commandId: randomUUID(),
								sessionId,
								approvalId: item.id,
								decision: approvalDecision(item),
							});
						} catch {
							// Answered elsewhere already.
						}
					}
				}
			} else if (isDeltaEnvelope(envelope) && envelope.delta.type === "text") {
				const { itemId, append, parentItemId } = envelope.delta;
				if (!parentItemId)
					texts.set(itemId, (texts.get(itemId) ?? "") + append);
			}
			settle();
			push();
			idle();
		};

		run.speaking.push(sp);
		changed();
		idle();
		const subscription = chat.subscribe(
			sessionId,
			{ deltas: ["text"] },
			{
				send: onEnvelope,
				close: () =>
					finish({
						status: "error",
						text: ours().join("\n\n"),
						error: "和这位参与者的会话断开了",
					}),
			},
		);
		try {
			const sent = chat.commands.prompt({
				commandId: randomUUID(),
				sessionId,
				clientId: randomUUID(),
				content: [{ type: "text", text: prepared.prompt }],
			});
			promptItemId = sent.itemId;
			settle();
			const end = await done;
			if (end === null) cancel();
			return end;
		} finally {
			clearTimeout(timer);
			clearTimeout(pushTimer);
			subscription.unsubscribe();
			run.speaking = run.speaking.filter((x) => x !== sp);
			changed();
		}
	}

	function finishMessage(
		id: string,
		messageId: string,
		end: TurnEnd | null,
		member: RoomMember | null,
	) {
		const message = rooms.get(id)?.messages.find((m) => m.id === messageId);
		if (!message || message.status !== "streaming") return;
		if (!end) {
			patchMessage(id, messageId, {
				status: "interrupted",
				activity: undefined,
			});
			return;
		}
		let text = member ? stripSelfPrefix(end.text, member.nickname) : end.text;
		let stances: RoomMessage["stances"];
		if (member && end.status === "done") {
			const split = splitStances(text);
			text = split.body;
			if (split.lines.length > 0) {
				stances = split.lines;
				const lines = split.lines;
				patchRoom(id, (room) => ({
					...room,
					issues: applyStances(
						room.issues ?? [],
						member.id,
						lines,
						message.seq,
					),
				}));
			}
		}
		text = text.trim();
		if (end.status === "done" && !text) text = "（没有发言）";
		patchMessage(id, messageId, {
			text: text || message.text,
			status: end.status,
			activity: undefined,
			error: end.status === "error" ? (end.error ?? "发言失败") : undefined,
			costUsd: end.costUsd,
			...(stances ? { stances } : {}),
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
			todo.map((memberId) =>
				speak(id, run, memberId, { research: { seen: marker.seq } }),
			),
		);
		if (run.generation !== generation || !rooms.has(id)) return false;
		for (const [i, end] of ends.entries()) {
			const member = rooms.get(id)?.members.find((m) => m.id === todo[i]);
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
		turn: {
			/** A research-phase brief; `seen` is where the phase began. */
			research?: { seen: number };
			/** A parallel round: what the record held when the round began. */
			cutoff?: number;
		} = {},
	): Promise<TurnEnd["status"] | "stopped"> {
		const member = requireMember(id, memberId);
		const message = addMessage(id, {
			role: "member",
			memberId,
			label: member.nickname,
			text: "",
			status: "streaming",
			...(turn.research ? { kind: "research" as const } : {}),
		});
		try {
			const end = await runTurn(id, run, message.id, memberId, () => {
				let m = requireMember(id, memberId);
				if (!revive(requireRoom(id), m)) {
					const sessionId = openSession(requireRoom(id), m);
					patchMember(id, memberId, {
						sessionId,
						seenSeq: 0,
						introDone: false,
						sessionCostUsd: 0,
					});
					m = requireMember(id, memberId);
				}
				const room = requireRoom(id);
				const prompt = turn.research
					? buildResearchPrompt(room, m)
					: buildTurnPrompt(room, m, turn.cutoff);
				patchMember(id, memberId, {
					// After research it has seen nothing of the others' briefs yet.
					seenSeq: turn.research
						? turn.research.seen
						: (turn.cutoff ?? message.seq - 1),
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
			finishMessage(id, message.id, end, requireMember(id, memberId));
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

	// -------------------------------------------------------------- actions

	function newMember(m: NewMember, color: number): RoomMember {
		return {
			...m,
			id: randomUUID(),
			color,
			sessionId: null,
			seenSeq: 0,
			introDone: false,
			removed: false,
		};
	}

	async function createRoom(input: NewRoom, start: boolean): Promise<string> {
		await load();
		const topic = input.topic.trim();
		if (!topic) throw new Error("请填写讨论话题");
		if (
			input.members.length < MIN_MEMBERS ||
			input.members.length > MAX_MEMBERS
		)
			throw new Error(`参与者需要 ${MIN_MEMBERS} 到 ${MAX_MEMBERS} 位`);
		const taken: string[] = [];
		const members = input.members.map((m, i) => {
			const nickname = checkNickname(m.nickname, taken);
			taken.push(nickname);
			return newMember({ ...m, nickname }, i);
		});
		const now = Date.now();
		const room: Room = {
			id: randomUUID(),
			topic,
			workspaceId: input.workspaceId,
			hostId: input.hostId,
			organizationId: input.organizationId,
			workspaceLabel: input.workspaceLabel,
			mode: input.mode,
			turnOrder: input.turnOrder,
			status: "idle",
			pauseReason: null,
			round: 0,
			roundsTarget: Math.max(1, Math.min(20, Math.round(input.roundsTarget))),
			costUsd: 0,
			researchFirst: input.researchFirst,
			members,
			messages: [],
			issues: [],
			createdAt: now,
			updatedAt: now,
		};
		rooms.set(room.id, room);
		scheduleSave(room.id);
		changed();
		if (start) startRounds(room.id);
		return room.id;
	}

	/** A room kept elsewhere (the desktop, before rooms lived here); false when already here. */
	async function importRoom(raw: Room): Promise<boolean> {
		await load();
		if (rooms.has(raw.id)) return false;
		rooms.set(raw.id, settleStranded({ ...raw, issues: raw.issues ?? [] }));
		scheduleSave(raw.id);
		changed();
		return true;
	}

	function updateRoom(
		id: string,
		fields: { topic?: string; mode?: RoomMode; turnOrder?: TurnOrder },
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
		if (fields.turnOrder && fields.turnOrder !== room.turnOrder)
			setFields(id, { turnOrder: fields.turnOrder });
	}

	async function deleteRoom(id: string) {
		const room = requireRoom(id);
		stopRoom(id);
		for (const m of room.members) closeSession(m.sessionId);
		runs.delete(id);
		clearTimeout(saveTimers.get(id));
		saveTimers.delete(id);
		rooms.delete(id);
		changed();
		await serial(id, () => rm(fileOf(id), { force: true }));
	}

	function addMember(id: string, m: NewMember) {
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

	function renameMember(id: string, memberId: string, raw: string) {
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
			members: r.members.map((m) =>
				m.id === memberId ? { ...m, nickname } : m,
			),
			messages: r.messages.map((m) =>
				m.memberId === memberId ? { ...m, label: nickname } : m,
			),
		}));
		system(id, `「${member.nickname}」改名为「${nickname}」`);
	}

	function removeMember(id: string, memberId: string) {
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
		closeSession(member.sessionId);
		system(id, `「${member.nickname}」离开了讨论`);
	}

	/** Random: N more rounds (default: up to the target, or 3 more once reached). Manual: everyone once. */
	function startRounds(id: string, rounds?: number) {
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

	/** Picks a room up where the host left it, on the same round target. */
	function resumeRoom(id: string) {
		const room = requireRoom(id);
		if (room.mode !== "random") return;
		system(id, "主机重启过，讨论自动继续");
		const run = runOf(id);
		run.auto = true;
		run.plan = room.round > 0 ? unspokenThisRound(room) : [];
		setFields(id, { status: "running", pauseReason: null });
		kick(id);
	}

	/** A failed speech again, then the rest of its round as before the failure. */
	function retrySpeaker(id: string, memberId: string) {
		const room = requireRoom(id);
		const run = runOf(id);
		if (room.mode === "random" && room.round > 0) {
			if (run.plan.length === 0) run.plan = unspokenThisRound(room);
			run.auto = true;
		}
		speakNow(id, memberId);
	}

	function speakNow(id: string, memberId: string) {
		const room = requireRoom(id);
		if (room.status === "summarizing") throw new Error("正在写总结，请稍等");
		requireMember(id, memberId);
		const run = runOf(id);
		run.queue = [memberId, ...run.queue.filter((x) => x !== memberId)];
		setFields(id, { status: "running", pauseReason: null });
		kick(id);
	}

	/** The moderator speaks; "@nickname" puts those participants next. */
	function postMessage(id: string, raw: string) {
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
		kick(id);
	}

	function stopRoom(id: string) {
		const run = runs.get(id);
		if (run) {
			run.auto = false;
			run.queue = [];
			run.generation++;
			run.looping = false;
			const speaking = run.speaking;
			run.speaking = [];
			for (const sp of speaking) sp.finish(null);
		}
		const room = rooms.get(id);
		if (room && (room.status === "running" || room.status === "summarizing"))
			setFields(id, { status: "paused", pauseReason: "stopped" });
		changed();
	}

	/** A fresh session of that participant's agent sums the discussion up from its issue list and speeches. */
	function summarize(id: string, memberId: string) {
		const room = requireRoom(id);
		const run = runOf(id);
		if (
			run.looping ||
			room.status === "running" ||
			room.status === "summarizing"
		)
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
				const end = await runTurn(id, run, message.id, null, () => {
					sessionId = openSession(requireRoom(id), member);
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
				closeSession(sessionId);
				if (run.generation === generation) {
					run.looping = false;
					if (rooms.get(id)?.status === "summarizing")
						setFields(id, { status: "paused", pauseReason: "summary" });
				}
				changed();
			}
		})();
	}

	/** Every action waits for the rooms on disk first. */
	const loaded =
		<A extends unknown[], R>(fn: (...args: A) => R) =>
		async (...args: A): Promise<Awaited<R>> => {
			await load();
			return await fn(...args);
		};

	return {
		load,
		watch,
		createRoom,
		importRoom,
		updateRoom: loaded(updateRoom),
		deleteRoom: loaded(deleteRoom),
		addMember: loaded(addMember),
		renameMember: loaded(renameMember),
		removeMember: loaded(removeMember),
		startRounds: loaded(startRounds),
		retrySpeaker: loaded(retrySpeaker),
		speakNow: loaded(speakNow),
		postMessage: loaded(postMessage),
		stopRoom: loaded(stopRoom),
		summarize: loaded(summarize),
	};
}
