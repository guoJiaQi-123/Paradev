import type { ChatTransport } from "@superset/chat/client";

export type SessionSearchHit = Awaited<
	ReturnType<ChatTransport["searchSessions"]>
>[number];

export interface SessionSearchRow {
	hit: SessionSearchHit;
	workspaceName: string;
	archived: boolean;
}

/** Each host's hits in its own order; a hit whose workspace this app cannot open is left out. */
export function sessionSearchRows(
	hitsByHost: readonly (readonly SessionSearchHit[])[],
	workspaceNames: ReadonlyMap<string, string>,
	archivedWorkspaceIds: ReadonlySet<string>,
	limit: number,
): SessionSearchRow[] {
	return hitsByHost
		.flat()
		.flatMap((hit) => {
			const workspaceName = workspaceNames.get(hit.scopeId);
			if (workspaceName === undefined) return [];
			return [
				{ hit, workspaceName, archived: archivedWorkspaceIds.has(hit.scopeId) },
			];
		})
		.slice(0, limit);
}
