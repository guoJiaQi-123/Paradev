import { useMemo } from "react";
import type { WorkspaceDirectory } from "renderer/components/DailyPlan/utils/goalWorkspaces";
import { useHostProjects } from "renderer/hooks/host-projects/useHostProjects";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { useSidebarWorkspaceStatuses } from "../../../../../../../../providers/DashboardSidebarWorkspaceStatusProvider";

/** Every host's workspaces, archived ones too, with their project and live status. */
export function useWorkspaceDirectory(): WorkspaceDirectory {
	const { workspaces, archivedWorkspaces, isReady } = useHostWorkspaces();
	const { projects } = useHostProjects();
	const statuses = useSidebarWorkspaceStatuses();
	return useMemo(() => {
		const projectNames = new Map(
			projects.map((project) => [project.projectKey, project.name]),
		);
		return {
			isReady,
			workspaces: [...workspaces, ...archivedWorkspaces].map((ws) => ({
				id: ws.id,
				name: ws.name,
				branch: ws.branch,
				projectId: ws.projectId,
				projectName: ws.projectId
					? (projectNames.get(ws.projectId) ?? null)
					: null,
				tags: ws.tags ?? [],
				archived: ws.archivedAt != null,
				lastActivityAt: ws.lastActivityAt,
				status: statuses.get(ws.id)?.status,
			})),
		};
	}, [workspaces, archivedWorkspaces, isReady, projects, statuses]);
}
