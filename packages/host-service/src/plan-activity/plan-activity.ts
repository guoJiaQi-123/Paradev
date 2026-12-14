import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { workspaceName } from "../agent-status/agent-status";
import type { AgentLifecycleEventType } from "../events";
import type { HostServiceContext } from "../types";

/**
 * Which workspaces had agents at work each day, kept for KEEP_DAYS in
 * ~/.paradev/synced/plan-activity.json: the devbox API joins it with the day
 * plan to show what moved and to draft the review. Titles and counts only.
 */
export interface SessionActivity {
	agent: string | null;
	title: string | null;
	turns: number;
	lastAt: number;
	running: boolean;
}

export type DayActivity = Record<
	string,
	{ name: string; sessions: Record<string, SessionActivity> }
>;

export interface PlanActivity {
	days: Record<string, DayActivity>;
}

const KEEP_DAYS = 14;
const FILE = join(homedir(), ".paradev", "synced", "plan-activity.json");
const WRITE_DELAY_MS = 5_000;
const TRACKED = new Set<AgentLifecycleEventType>(["Start", "Stop", "Failed"]);

/** The plan's calendar day, Beijing time. */
export function planDate(at: number): string {
	return new Date(at + 8 * 3_600_000).toISOString().slice(0, 10);
}

export function recordActivity(
	activity: PlanActivity,
	event: {
		workspaceId: string;
		workspace: string;
		terminalId: string;
		eventType: AgentLifecycleEventType;
		occurredAt: number;
		agent: string | null;
		title: string | null;
	},
): void {
	if (!TRACKED.has(event.eventType)) return;
	const running = event.eventType === "Start";
	const date = planDate(event.occurredAt);
	const day = activity.days[date] ?? {};
	activity.days[date] = day;
	const workspace = day[event.workspaceId] ?? { name: "", sessions: {} };
	day[event.workspaceId] = workspace;
	workspace.name = event.workspace;
	const before = workspace.sessions[event.terminalId];
	workspace.sessions[event.terminalId] = {
		agent: event.agent ?? before?.agent ?? null,
		title: event.title ?? before?.title ?? null,
		turns: (before?.turns ?? 0) + (before?.running && !running ? 1 : 0),
		lastAt: event.occurredAt,
		running,
	};
	for (const old of Object.keys(activity.days).sort().slice(0, -KEEP_DAYS))
		delete activity.days[old];
}

let activity: PlanActivity | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function load(): PlanActivity {
	try {
		const parsed = JSON.parse(readFileSync(FILE, "utf-8")) as PlanActivity;
		if (parsed && typeof parsed.days === "object") return parsed;
	} catch {}
	return { days: {} };
}

function write() {
	timer = null;
	try {
		mkdirSync(join(FILE, ".."), { recursive: true });
		const tmp = `${FILE}.${process.pid}.tmp`;
		writeFileSync(tmp, JSON.stringify(activity));
		renameSync(tmp, FILE);
	} catch (error) {
		console.warn("[plan-activity] write failed", error);
	}
}

function chatTitle(ctx: HostServiceContext, terminalId: string): string | null {
	const sessionId = ctx.terminalAgentStore.getChat(terminalId)?.chatSessionId;
	if (!sessionId) return null;
	return ctx.runtime.chat?.()?.sessions.get(sessionId)?.title ?? null;
}

export function trackPlanActivity(
	ctx: HostServiceContext,
	event: {
		workspaceId: string;
		eventType: AgentLifecycleEventType;
		terminalId: string;
		agent?: { agentId: string };
		occurredAt: number;
	},
): void {
	if (!TRACKED.has(event.eventType)) return;
	activity ??= load();
	recordActivity(activity, {
		...event,
		workspace: workspaceName(ctx, event.workspaceId),
		agent: event.agent?.agentId ?? null,
		// A chat is named a few turns in, so its title is read as each turn ends.
		title:
			event.eventType === "Start" ? null : chatTitle(ctx, event.terminalId),
	});
	if (!timer) timer = setTimeout(write, WRITE_DELAY_MS);
}
