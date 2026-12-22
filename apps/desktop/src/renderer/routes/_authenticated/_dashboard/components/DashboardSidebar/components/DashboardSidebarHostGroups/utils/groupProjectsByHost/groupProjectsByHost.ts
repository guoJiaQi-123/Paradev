import type { DashboardSidebarProject } from "../../../../types";
import { getProjectChildrenWorkspaces } from "../../../../utils/projectChildren";

export interface SidebarHostInfo {
	hostId: string;
	hostName: string;
	isLocal: boolean;
	isCloud: boolean;
	isOnline: boolean;
}

export interface SidebarHostGroup extends SidebarHostInfo {
	projects: DashboardSidebarProject[];
	workspaceCount: number;
}

const THIS_MAC: SidebarHostInfo = {
	hostId: "__local__",
	hostName: "Mac 本机",
	isLocal: true,
	isCloud: false,
	isOnline: true,
};

const rank = (host: SidebarHostInfo) =>
	host.isCloud ? 2 : host.isLocal ? 1 : 0;

/** Remote hosts first, then this Mac, then the cloud. */
export function groupProjectsByHost(
	projects: DashboardSidebarProject[],
	hostInfoByProjectId: Map<string, SidebarHostInfo>,
): SidebarHostGroup[] {
	const byHost = new Map<string, SidebarHostGroup>();
	for (const project of projects) {
		const info = hostInfoByProjectId.get(project.id) ?? THIS_MAC;
		const group = byHost.get(info.hostId) ?? {
			...info,
			projects: [],
			workspaceCount: 0,
		};
		byHost.set(info.hostId, group);
		group.projects.push(project);
		group.workspaceCount += getProjectChildrenWorkspaces(
			project.children,
		).length;
	}
	return [...byHost.values()].sort(
		(a, b) =>
			rank(a) - rank(b) ||
			Number(b.isOnline) - Number(a.isOnline) ||
			a.hostName.localeCompare(b.hostName),
	);
}
