import { useLiveQuery } from "@tanstack/react-db";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { env } from "renderer/env.renderer";
import { useDashboardSidebarState } from "renderer/routes/_authenticated/hooks/useDashboardSidebarState";
import { useCollections } from "renderer/routes/_authenticated/providers/CollectionsProvider";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { type ArchiveSnapshot, planArchiveSync } from "./planArchiveSync";

const SNAPSHOT_KEY = "paradev.workspaceArchiveSync.v1";
const QUERY_KEY = ["workspace-archive"];
const url = () =>
	`${env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "")}/api/workspace-archive`;

function readSnapshot(): ArchiveSnapshot | null {
	try {
		const raw = localStorage.getItem(SNAPSHOT_KEY);
		return raw ? (JSON.parse(raw) as ArchiveSnapshot) : null;
	} catch {
		return null;
	}
}

async function post(ids: string[], archived: boolean) {
	if (ids.length === 0) return;
	const res = await fetch(url(), {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ ids, archived }),
	});
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/**
 * Keeps the sidebar's 已归档 in step with the archive the phone uses (kept on
 * the devbox): archiving on either one archives on both.
 */
export function WorkspaceArchiveSync() {
	const collections = useCollections();
	const queryClient = useQueryClient();
	const { workspaces } = useHostWorkspaces();
	const { ensureWorkspaceInSidebar, hideWorkspaceInSidebar } =
		useDashboardSidebarState();
	const { data: rows = [], isReady } = useLiveQuery(
		(q) =>
			q
				.from({ state: collections.workspaceLocalState })
				.select(({ state }) => ({
					workspaceId: state.workspaceId,
					isHidden: state.sidebarState.isHidden,
				})),
		[collections],
	);
	const server = useQuery({
		queryKey: QUERY_KEY,
		queryFn: async (): Promise<{ archivedAt: Record<string, number> }> => {
			const res = await fetch(url());
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return res.json();
		},
		refetchInterval: 30_000,
	});
	const projectOf = useMemo(
		() => new Map(workspaces.map((w) => [w.id, w.projectId ?? null])),
		[workspaces],
	);

	useEffect(() => {
		if (!isReady || !server.data || projectOf.size === 0) return;
		const plan = planArchiveSync({
			// Every hidden row, not only those on hosts that answered: a host
			// still loading must not read as its archives being brought back.
			local: new Set(
				rows.filter((row) => row.isHidden).map((row) => row.workspaceId),
			),
			server: new Set(Object.keys(server.data.archivedAt)),
			known: new Set(projectOf.keys()),
			previous: readSnapshot(),
		});
		// Written first: the hides and shows below re-run this effect, and
		// that pass has to see them as already handled.
		localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(plan.next));
		for (const id of plan.hide) {
			hideWorkspaceInSidebar(id, projectOf.get(id) ?? null);
		}
		for (const id of plan.show) {
			ensureWorkspaceInSidebar(id, projectOf.get(id) ?? null, {
				revealProject: false,
			});
		}
		if (plan.archive.length > 0 || plan.restore.length > 0) {
			void Promise.all([post(plan.archive, true), post(plan.restore, false)])
				.catch((error) => {
					// Not sent: forget this pass so the next one sends it again.
					localStorage.removeItem(SNAPSHOT_KEY);
					console.warn("[workspace-archive] sync failed", error);
				})
				.finally(() => queryClient.invalidateQueries({ queryKey: QUERY_KEY }));
		}
	}, [
		isReady,
		rows,
		server.data,
		projectOf,
		hideWorkspaceInSidebar,
		ensureWorkspaceInSidebar,
		queryClient,
	]);
	return null;
}
