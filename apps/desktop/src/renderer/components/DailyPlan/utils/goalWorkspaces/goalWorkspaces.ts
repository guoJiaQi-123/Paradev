import type { ActivePaneStatus } from "shared/tabs-types";
import {
	getItemWorkspaces,
	type PlanItem,
	type PlanSessionLine,
} from "../../types";

export interface PlanWorkspace {
	id: string;
	name: string;
	branch: string;
	projectId: string | null;
	projectName: string | null;
	tags: string[];
	archived: boolean;
	lastActivityAt: number | null;
	/** Undefined when the sidebar does not follow this workspace. */
	status: ActivePaneStatus | null | undefined;
}

export interface WorkspaceDirectory {
	/** False until every host answered; a workspace missing before that is not gone. */
	isReady: boolean;
	workspaces: PlanWorkspace[];
}

export interface GoalWorkspace {
	id: string;
	name: string;
	projectName: string | null;
	/** The sidebar group that brings it in; null for a workspace linked by itself. */
	group: string | null;
	presence: "live" | "archived" | "gone";
	status: ActivePaneStatus | null;
	/** What ran in it today, newest first. */
	sessions: PlanSessionLine[];
	lastActivityAt: number | null;
}

const PRESENCE_ORDER = { live: 0, archived: 1, gone: 2 };

const attention = (workspace: GoalWorkspace) => (workspace.status ? 0 : 1);
const idleToday = (workspace: GoalWorkspace) =>
	workspace.sessions.length > 0 ? 0 : 1;

/** Every workspace that works on a goal: those linked to it, then its groups' members. */
export function goalWorkspaces(
	item: PlanItem,
	sessions: PlanSessionLine[],
	directory: WorkspaceDirectory,
): GoalWorkspace[] {
	const byId = new Map(directory.workspaces.map((ws) => [ws.id, ws]));
	const found = new Map<string, GoalWorkspace>();
	const add = (id: string, savedName: string, group: string | null) => {
		if (found.has(id)) return;
		const known = byId.get(id);
		const ran = sessions.filter((session) => session.workspaceId === id);
		const missing = directory.isReady ? "gone" : "live";
		const running = ran.some((session) => session.running) ? "working" : null;
		found.set(id, {
			id,
			name: known?.name || known?.branch || savedName,
			projectName: known?.projectName ?? null,
			group,
			presence: known ? (known.archived ? "archived" : "live") : missing,
			status: known?.status === undefined ? running : known.status,
			sessions: ran,
			lastActivityAt: known?.lastActivityAt ?? null,
		});
	};
	for (const link of getItemWorkspaces(item)) add(link.id, link.name, null);
	for (const group of item.groups ?? []) {
		if (!group.tag) continue;
		for (const ws of directory.workspaces) {
			if (ws.archived || !ws.tags.includes(group.tag)) continue;
			if (group.projectId && group.projectId !== ws.projectId) continue;
			add(ws.id, ws.name, group.name);
		}
	}
	return [...found.values()].sort(
		(a, b) =>
			PRESENCE_ORDER[a.presence] - PRESENCE_ORDER[b.presence] ||
			attention(a) - attention(b) ||
			idleToday(a) - idleToday(b) ||
			(b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0),
	);
}

const DAY_MS = 86_400_000;
const beijingDay = (at: number) => Math.floor((at + 8 * 3_600_000) / DAY_MS);

export function lastActiveText(at: number | null, now: number): string {
	if (!at) return "";
	const days = beijingDay(now) - beijingDay(at);
	if (days <= 0) return "今天用过";
	return days === 1 ? "昨天用过" : `${days} 天前用过`;
}
