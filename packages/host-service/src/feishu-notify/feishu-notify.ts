import { createHmac } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { resolveAppHomeDir } from "@superset/agent-setup/paths";
import { eq } from "drizzle-orm";
import { workspaces } from "../db/schema";
import type { Room } from "../discussion-rooms/roomLogic";
import { topicTitle } from "../discussion-rooms/roomLogic";
import type { AgentLifecycleEventType } from "../events";
import { getProjectIncludingDeleted } from "../projects/local-project-store";
import type { HostServiceContext } from "../types";

/**
 * Feishu messages for what the phone would want to know: an agent waiting
 * for approval, failing, or finishing a turn that ran a while, and a
 * discussion that stopped on its own. Off until ~/.paradev/feishu-notify.json
 * exists — `{ "webhook": "https://open.feishu.cn/…/hook/…", "secret"?: "…",
 * "minTurnSeconds"?: 30 }` — and re-read when that file changes, so turning
 * it on or off needs no restart. `planMorning` / `planEvening` ("HH:MM",
 * Beijing time, or null for off) move the plan's two daily cards.
 */
export interface FeishuConfig {
	webhook: string;
	secret?: string;
	minTurnSeconds?: number;
	planMorning?: string | null;
	planEvening?: string | null;
}

const CONFIG_FILE = () => join(resolveAppHomeDir(), "feishu-notify.json");
let cached: { mtimeMs: number; config: FeishuConfig | null } | null = null;

export function config(): FeishuConfig | null {
	try {
		const { mtimeMs } = statSync(CONFIG_FILE());
		if (cached?.mtimeMs !== mtimeMs) {
			const parsed = JSON.parse(readFileSync(CONFIG_FILE(), "utf-8"));
			cached = {
				mtimeMs,
				config:
					typeof parsed?.webhook === "string" &&
					parsed.webhook.startsWith("https://")
						? parsed
						: null,
			};
		}
		return cached.config;
	} catch {
		cached = null;
		return null;
	}
}

export type Card = {
	title: string;
	template: "orange" | "red" | "green" | "blue";
	lines: string[];
	body?: string;
	link?: string;
};

export function send({ webhook, secret }: FeishuConfig, card: Card) {
	const signed = secret
		? (() => {
				const timestamp = String(Math.floor(Date.now() / 1000));
				const sign = createHmac("sha256", `${timestamp}\n${secret}`)
					.update("")
					.digest("base64");
				return { timestamp, sign };
			})()
		: {};
	// Card 2.0: its markdown component renders the tables, code and lists
	// agents write; 1.0's lark_md and plain_text showed them as raw text.
	const elements: unknown[] = [];
	if (card.lines.length > 0)
		elements.push({ tag: "markdown", content: card.lines.join("\n") });
	if (card.body) elements.push({ tag: "markdown", content: card.body });
	if (card.link) {
		elements.push({
			tag: "button",
			type: "primary",
			text: { tag: "plain_text", content: "在手机上打开" },
			behaviors: [
				{
					type: "open_url",
					default_url: card.link,
					ios_url: card.link,
					android_url: card.link,
					pc_url: "",
				},
			],
		});
	}
	void fetch(webhook, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			...signed,
			msg_type: "interactive",
			card: {
				schema: "2.0",
				header: {
					title: { tag: "plain_text", content: card.title },
					template: card.template,
				},
				body: { elements },
			},
		}),
	})
		.then(async (res) => {
			const body = (await res.json().catch(() => null)) as {
				code?: number;
				msg?: string;
			} | null;
			if (!res.ok || (body?.code ?? 0) !== 0) {
				console.warn("[feishu-notify] not delivered", res.status, body?.msg);
			}
		})
		.catch((error) => console.warn("[feishu-notify] send failed", error));
}

/**
 * Whole lines up to `max` characters, so a cut never lands inside a table row
 * or a bold; a code block left open is closed.
 */
export function clipMarkdown(text: string, max: number): string {
	if (text.length <= max) return text;
	const kept: string[] = [];
	let used = 0;
	for (const line of text.split("\n")) {
		if (used + line.length > max) break;
		kept.push(line);
		used += line.length + 1;
	}
	// ponytail: a single line longer than `max` is cut mid-line and may split a bold.
	if (kept.length === 0) kept.push(text.slice(0, max));
	if (kept.filter((line) => line.trimStart().startsWith("```")).length % 2)
		kept.push("```");
	return `${kept.join("\n")}\n…`;
}

/**
 * Agent text goes to a shared chat, where card markdown reads Feishu tags
 * (`<at id=all>`, `<font>`…) as markup; outside code, `<` is shown literally.
 */
export function escapeCardMarkup(text: string): string {
	return text
		.split(/(```[\s\S]*?```|`[^`\n]*`)/)
		.map((part, index) => (index % 2 ? part : part.replace(/</g, "&#60;")))
		.join("");
}

const AGENT_NAMES: Record<string, string> = {
	claude: "Claude",
	codex: "Codex",
	pi: "Pi",
	pdev: "Pdev",
	opencode: "OpenCode",
	agy: "Antigravity",
};

/** What a change of state is worth saying, if anything. */
export function notifyHeading(
	prev: { type: AgentLifecycleEventType; since: number } | undefined,
	type: AgentLifecycleEventType,
	at: number,
	minTurnMs: number,
	backgroundTasks = 0,
): { text: string; template: "orange" | "red" | "green" } | null {
	if (type === "PermissionRequest")
		return { text: "等你批准", template: "orange" };
	if (type === "Failed") return { text: "出错停下了", template: "red" };
	// The turn ended but the agent left work running (a monitor, a subagent),
	// so it is not finished and will say more on its own.
	if (backgroundTasks > 0) return null;
	if (type === "Stop" && prev?.type === "Start" && at - prev.since >= minTurnMs)
		return { text: "跑完了", template: "green" };
	return null;
}

// A background task that ends during a turn is reported to the agent only
// after the turn, which then starts again a few seconds later.
const FINISH_GRACE_MS = 15_000;

type LifecycleState = {
	type: AgentLifecycleEventType;
	since: number;
	turnStart?: number;
	background?: boolean;
};

/** A Start that continues the work of the last turn keeps that turn's start. */
export function nextLifecycleState(
	prev: LifecycleState | undefined,
	type: AgentLifecycleEventType,
	at: number,
	backgroundTasks: number,
): LifecycleState {
	if (type === "Stop" && prev?.type === "Start")
		return {
			type,
			since: at,
			turnStart: prev.since,
			background: backgroundTasks > 0,
		};
	if (
		type === "Start" &&
		prev?.type === "Stop" &&
		prev.turnStart !== undefined &&
		(prev.background || at - prev.since < FINISH_GRACE_MS)
	)
		return { type, since: prev.turnStart };
	return { type, since: at };
}

// Last state per session, to notify on changes only. A host restart forgets
// it, so the first event after one is never a "finished".
const lastState = new Map<string, LifecycleState>();

export function notifyAgentLifecycle(
	ctx: HostServiceContext,
	event: {
		workspaceId: string;
		eventType: AgentLifecycleEventType;
		terminalId: string;
		agent?: { agentId: string };
		preview?: string;
		occurredAt: number;
	},
): void {
	// Attach/detach say who is looking, not what the agent is doing.
	if (event.eventType === "Attached" || event.eventType === "Detached") return;
	const prev = lastState.get(event.terminalId);
	if (prev?.type === event.eventType) return;
	const backgroundTasks = () =>
		ctx.terminalAgentStore.getChat(event.terminalId)?.backgroundTasks?.length ??
		0;
	const state = nextLifecycleState(
		prev,
		event.eventType,
		event.occurredAt,
		backgroundTasks(),
	);
	lastState.set(event.terminalId, state);
	const settings = config();
	if (!settings) return;

	const heading = notifyHeading(
		prev,
		event.eventType,
		event.occurredAt,
		(settings.minTurnSeconds ?? 30) * 1000,
		backgroundTasks(),
	);
	if (!heading) return;
	if (heading.template !== "green") {
		sendLifecycle(ctx, settings, event, heading, prev);
		return;
	}
	setTimeout(() => {
		if (lastState.get(event.terminalId) === state && backgroundTasks() === 0)
			sendLifecycle(ctx, settings, event, heading, prev);
	}, FINISH_GRACE_MS).unref();
}

function sendLifecycle(
	ctx: HostServiceContext,
	settings: FeishuConfig,
	event: Parameters<typeof notifyAgentLifecycle>[1],
	heading: NonNullable<ReturnType<typeof notifyHeading>>,
	prev: LifecycleState | undefined,
): void {
	const workspace = ctx.db.query.workspaces
		.findFirst({
			where: eq(workspaces.id, event.workspaceId),
			columns: { name: true, branch: true, projectId: true },
		})
		.sync();
	const project = workspace?.projectId
		? getProjectIncludingDeleted(ctx.db, workspace.projectId)
		: null;
	const name = workspace?.name || workspace?.branch || "未命名工作区";
	const agent = event.agent
		? (AGENT_NAMES[event.agent.agentId] ?? event.agent.agentId)
		: "Agent";
	const minutes =
		heading.text === "跑完了" && prev
			? Math.round((event.occurredAt - prev.since) / 60_000)
			: null;
	send(settings, {
		title: `${agent} ${heading.text} · ${name}`,
		template: heading.template,
		lines: [
			project ? `**项目**：${project.name}` : "",
			minutes ? `**用时**：约 ${minutes} 分钟` : "",
		].filter(Boolean),
		body: event.preview
			? escapeCardMarkup(clipMarkdown(event.preview.trim(), 1000))
			: undefined,
		link: `paradev://workspace/${event.workspaceId}?tab=${encodeURIComponent(event.terminalId)}`,
	});
}

const ROOM_STOP_REASON: Record<string, string> = {
	rounds: "约定的轮数讨论完了",
	converged: "大家意见已经收敛",
	summary: "总结写好了",
	research: "调研完了，有人在问你",
	waiting: "有人在问你",
	error: "有人发言出错",
};

/** A discussion stopped by itself (not by you pressing stop). */
export function notifyRoomStopped(room: Room): void {
	const settings = config();
	if (!settings) return;
	const reason = room.pauseReason;
	if (!reason || reason === "stopped" || reason === "restart") return;
	send(settings, {
		title: `讨论停了 · ${topicTitle(room.topic)}`,
		template: "blue",
		lines: [
			`**原因**：${ROOM_STOP_REASON[reason] ?? "讨论停了"}`,
			`**轮数**：${room.round}`,
		],
		link: `paradev://discussions/${room.hostId}/${room.id}`,
	});
}
