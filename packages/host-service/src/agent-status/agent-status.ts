import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { workspaces } from "../db/schema";
import type { AgentLifecycleEventType } from "../events";
import type { HostServiceContext } from "../types";

/**
 * Which sessions on this host are working or waiting, kept in
 * ~/.paradev/synced/agent-status.json for the devbox API to serve to the
 * phone's home-screen widget (which has no login to ask the host itself).
 * Names and states only; nothing from the conversation.
 */
type State = "working" | "waiting" | "failed" | "idle";

const STATE: Partial<Record<AgentLifecycleEventType, State>> = {
	Start: "working",
	PermissionRequest: "waiting",
	Failed: "failed",
	Stop: "idle",
};

interface Entry {
	workspaceId: string;
	workspace: string;
	state: State;
	at: number;
}

const FILE = join(homedir(), ".paradev", "synced", "agent-status.json");
const sessions = new Map<string, Entry>();
const names = new Map<string, string>();
let timer: ReturnType<typeof setTimeout> | null = null;

function write() {
	timer = null;
	try {
		mkdirSync(join(FILE, ".."), { recursive: true });
		const tmp = `${FILE}.${process.pid}.tmp`;
		writeFileSync(
			tmp,
			JSON.stringify({
				updatedAt: Date.now(),
				sessions: [...sessions].map(([id, entry]) => ({ id, ...entry })),
			}),
		);
		renameSync(tmp, FILE);
	} catch (error) {
		console.warn("[agent-status] write failed", error);
	}
}

export function workspaceName(
	ctx: HostServiceContext,
	workspaceId: string,
): string {
	let name = names.get(workspaceId);
	if (name === undefined) {
		const row = ctx.db.query.workspaces
			.findFirst({
				where: eq(workspaces.id, workspaceId),
				columns: { name: true, branch: true },
			})
			.sync();
		name = row?.name || row?.branch || "未命名工作区";
		names.set(workspaceId, name);
	}
	return name;
}

export function trackAgentStatus(
	ctx: HostServiceContext,
	event: {
		workspaceId: string;
		eventType: AgentLifecycleEventType;
		terminalId: string;
		occurredAt: number;
	},
): void {
	const state = STATE[event.eventType];
	if (!state) return;
	const workspace = workspaceName(ctx, event.workspaceId);
	const before = sessions.get(event.terminalId);
	sessions.set(event.terminalId, {
		workspaceId: event.workspaceId,
		workspace,
		state,
		at: event.occurredAt,
	});
	// Idle sessions only matter as "no longer working": drop old ones.
	const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
	for (const [id, entry] of sessions) {
		if (entry.at < dayAgo) sessions.delete(id);
	}
	// A state change is written at once; a working session's heartbeat (Start
	// fires on every tool use) at most every 20s.
	if (before?.state !== state) {
		if (timer) clearTimeout(timer);
		write();
	} else {
		timer ??= setTimeout(write, 20_000);
	}
}
