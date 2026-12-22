import { randomUUID } from "node:crypto";
import type { DurableEnvelope, Turn } from "@superset/chat/protocol";
import type { ChatRuntime, ChatSessionRow } from "@superset/chat-runtime";
import { readPage } from "@superset/chat-runtime";
import { PersistedMap } from "../seen-marks";
import { conversationChat } from "../trpc/router/sessions/session-service";
import { sessionsClientId } from "../trpc/router/sessions/utils/sessionsClientId";

/**
 * A chat that hands work to another chat ends its turn instead of polling:
 * when the worker is done, its answer is sent to the chat that asked. What is
 * still owed is kept in a file, so it survives a host restart.
 */
export type SessionReport = {
	parentSessionId: string;
	childSessionId: string;
	workspaceId: string;
	/** The first line of what the worker was asked. */
	title: string;
	/** The worker's journal seq when it was asked; an older turn is not the answer. */
	askedSeq: number;
	askedAt: number;
	state: "working" | "done" | "failed" | "stopped";
	reply?: string;
	endedAt?: number;
	deliveredAt?: number;
	failedDeliveries?: number;
};

export type SessionReports = ReturnType<typeof createSessionReports>;

const BUSY = new Set<string>(["starting", "running", "awaiting_input"]);
const STATE_OF_TURN = {
	completed: "done",
	failed: "failed",
	interrupted: "stopped",
} as const;
const MAX_DELIVERIES = 3;
const KEEP_DELIVERED_MS = 7 * 24 * 60 * 60 * 1000;
const TITLE_CHARS = 100;
const REPLY_CHARS = 4_000;
const TAIL_EVENTS = 200;

const isReport = (value: unknown): value is SessionReport =>
	typeof value === "object" &&
	value !== null &&
	"parentSessionId" in value &&
	"childSessionId" in value;

const keyOf = (report: SessionReport) =>
	`${report.parentSessionId}:${report.childSessionId}`;

function reportText(ready: SessionReport[], working: SessionReport[]): string {
	const parts = ready.map((report) =>
		[
			`## ${report.title} (${report.state})`,
			`workspace ${report.workspaceId}, session ${report.childSessionId}`,
			"",
			report.reply ?? "The worker left no final message.",
		].join("\n"),
	);
	return [
		"[Paradev] Report from the chats you started:",
		...parts,
		working.length > 0
			? `Still working: ${working.map((report) => report.title).join("; ")}. You get their reports too, so end your turn when there is nothing else to do.`
			: "No other worker owes you a report.",
	].join("\n\n");
}

export function createSessionReports(options: {
	file: string;
	chat: () => ChatRuntime;
	/** Starts a stopped chat's agent again; null when nothing was saved to start from. */
	restart: (session: ChatSessionRow) => Promise<{ sessionId: string } | null>;
}) {
	const reports = new PersistedMap<SessionReport>(options.file, isReport);
	const delivering = new Set<string>();
	let sweepTimer: ReturnType<typeof setTimeout> | null = null;

	const all = () => Object.values(reports.toObject());
	const save = (report: SessionReport) => {
		reports.set(keyOf(report), report);
		reports.flush();
	};
	const owed = (report: SessionReport) =>
		!report.deliveredAt && (report.failedDeliveries ?? 0) < MAX_DELIVERIES;

	/** The chat that carries this chat's conversation now, after a resume too. */
	const current = (sessionId: string): ChatSessionRow | null => {
		const chat = options.chat();
		const row = chat.sessions.get(sessionId);
		return row ? conversationChat(chat, row) : null;
	};

	const lastTurn = (
		sessionId: string,
	): { turn: Turn; seq: number; reply?: string } | null => {
		const page = readPage(options.chat().db, sessionId, { limit: TAIL_EVENTS });
		if (!page.ok) return null;
		const newestFirst = [...page.envelopes].reverse();
		for (const { event, cursor } of newestFirst) {
			if (event.type !== "turn") continue;
			for (const { event: other } of newestFirst) {
				if (other.type !== "item" || other.turnId !== event.turn.id) continue;
				const { kind, text, parentItemId } = other.item;
				if (kind !== "agent_message" || parentItemId) continue;
				if (typeof text !== "string" || !text.trim()) continue;
				const reply =
					text.length > REPLY_CHARS
						? `${text.slice(0, REPLY_CHARS)}\n[cut: read the rest with sessions read]`
						: text;
				return { turn: event.turn, seq: cursor.seq, reply };
			}
			return { turn: event.turn, seq: cursor.seq };
		}
		return null;
	};

	const settle = (report: SessionReport) => {
		const row = current(report.childSessionId);
		const over = { ...report, endedAt: Date.now() };
		if (!row) return save({ ...over, state: "stopped" });
		const live = options.chat().live.get(row.sessionId)?.state;
		if (live && BUSY.has(live.status)) return;
		if (live?.backgroundTasks?.some((task) => task.kind === "subagent")) return;

		const last = lastTurn(row.sessionId);
		const answers =
			last !== null &&
			(row.sessionId !== report.childSessionId || last.seq > report.askedSeq);
		if (
			answers &&
			last.turn.status !== "running" &&
			last.turn.error?.kind !== "host_stopped"
		) {
			save({
				...over,
				state: STATE_OF_TURN[last.turn.status],
				...(last.reply ? { reply: last.reply } : {}),
			});
		} else if (row.closedAt && row.closedByUser) {
			save({ ...over, state: "stopped" });
		}
	};

	const deliver = async (parentSessionId: string) => {
		if (delivering.has(parentSessionId)) return;
		const mine = all().filter(
			(report) => report.parentSessionId === parentSessionId && owed(report),
		);
		const ready = mine.filter((report) => report.state !== "working");
		if (ready.length === 0) return;

		const parent = current(parentSessionId);
		if (!parent || (parent.closedAt && parent.closedByUser)) {
			for (const report of ready)
				save({ ...report, failedDeliveries: MAX_DELIVERIES });
			return;
		}
		const live = options.chat().live.get(parent.sessionId);
		// Its own end of turn sweeps again.
		if (live && BUSY.has(live.state.status)) return;

		delivering.add(parentSessionId);
		try {
			const target =
				live && live.state.status !== "dead"
					? parent
					: await options.restart(parent);
			if (!target) throw new Error("its agent cannot be started again");
			const commandId = randomUUID();
			options.chat().commands.prompt({
				commandId,
				sessionId: target.sessionId,
				clientId: sessionsClientId(commandId),
				content: [
					{
						type: "text",
						text: reportText(
							ready,
							mine.filter((report) => report.state === "working"),
						),
					},
				],
			});
			for (const report of ready) save({ ...report, deliveredAt: Date.now() });
		} catch (error) {
			console.warn(
				`[session-reports] could not reach chat ${parentSessionId}`,
				error,
			);
			for (const report of ready)
				save({
					...report,
					failedDeliveries: (report.failedDeliveries ?? 0) + 1,
				});
		} finally {
			delivering.delete(parentSessionId);
		}
	};

	const sweep = async () => {
		sweepTimer = null;
		for (const report of all()) {
			if (report.state === "working") settle(report);
		}
		const parents = new Set(
			all()
				.filter(owed)
				.map((report) => report.parentSessionId),
		);
		await Promise.all([...parents].map(deliver));
	};
	const sweepSoon = () => {
		if (sweepTimer || !all().some(owed)) return;
		sweepTimer = setTimeout(() => {
			sweep().catch((error) =>
				console.warn("[session-reports] sweep failed", error),
			);
		}, 0);
	};

	return {
		/** The chat with this ID, or the one running in this terminal, which is what an agent knows of itself. */
		resolveParent(id: string): string | null {
			const chat = options.chat();
			return (
				chat.sessions.get(id)?.sessionId ??
				chat.live.forTerminal(id)?.sessionId ??
				null
			);
		},

		expect(
			asked: Pick<
				SessionReport,
				"parentSessionId" | "childSessionId" | "workspaceId" | "askedSeq"
			> & { prompt: string },
		): void {
			const { prompt, ...rest } = asked;
			const firstLine = prompt.trim().split("\n", 1)[0] ?? "";
			save({
				...rest,
				title: firstLine.slice(0, TITLE_CHARS) || "Untitled work",
				askedAt: Date.now(),
				state: "working",
			});
			sweepSoon();
		},

		/** What this chat's workers were asked and how far each is, newest first. */
		list(parentSessionId: string): SessionReport[] {
			const parent = current(parentSessionId)?.sessionId ?? parentSessionId;
			return all()
				.filter(
					(report) =>
						(current(report.parentSessionId)?.sessionId ??
							report.parentSessionId) === parent,
				)
				.sort((a, b) => b.askedAt - a.askedAt);
		},

		note({ event }: DurableEnvelope): void {
			if (event.type === "turn" && event.turn.status !== "running") sweepSoon();
			if (event.type === "session" && !BUSY.has(event.session.status))
				sweepSoon();
		},

		/** At boot: the workers still owing a report, for the caller to start again. */
		load(): string[] {
			for (const report of all()) {
				if ((report.deliveredAt ?? Date.now()) < Date.now() - KEEP_DELIVERED_MS)
					reports.delete(keyOf(report));
			}
			sweepSoon();
			return all()
				.filter((report) => report.state === "working")
				.map((report) => report.childSessionId);
		},
	};
}
