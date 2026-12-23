import { cn } from "@superset/ui/utils";
import type { ReactNode } from "react";
import { HiChevronRight } from "react-icons/hi2";
import { LuCloud, LuLaptop, LuServer } from "react-icons/lu";
import { useSidebarSectionsCollapseStore } from "renderer/stores/sidebar-sections-collapse";
import { SidebarHostGroupProvider } from "../../providers/SidebarHostGroupProvider";
import type { DashboardSidebarProject } from "../../types";
import {
	groupProjectsByHost,
	type SidebarHostInfo,
} from "./utils/groupProjectsByHost";

interface DashboardSidebarHostGroupsProps {
	projects: DashboardSidebarProject[];
	hostInfoByProjectId: Map<string, SidebarHostInfo>;
	isFilterActive: boolean;
	renderProjects: (projects: DashboardSidebarProject[]) => ReactNode;
}

export function DashboardSidebarHostGroups({
	projects,
	hostInfoByProjectId,
	isFilterActive,
	renderProjects,
}: DashboardSidebarHostGroupsProps) {
	const collapsedHosts = useSidebarSectionsCollapseStore(
		(s) => s.collapsedHosts,
	);
	const toggleHost = useSidebarSectionsCollapseStore((s) => s.toggleHost);
	const hosts = groupProjectsByHost(projects, hostInfoByProjectId);
	if (hosts.length < 2 && hosts.every((host) => host.isLocal)) {
		return renderProjects(projects);
	}

	return hosts.map((host) => {
		const isCollapsed = !isFilterActive && Boolean(collapsedHosts[host.hostId]);
		const HostIcon = host.isCloud
			? LuCloud
			: host.isLocal
				? LuLaptop
				: LuServer;
		return (
			<div key={host.hostId} className="mt-2 first:mt-0.5">
				<button
					type="button"
					onClick={() => toggleHost(host.hostId)}
					className="group mx-2 mb-0.5 flex h-6 w-[calc(100%-1rem)] items-center gap-1.5 rounded-md px-2 text-left text-[11px] font-medium text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
				>
					<HiChevronRight
						className={cn(
							"size-3 shrink-0 text-muted-foreground/80 transition-transform duration-150",
							!isCollapsed && "rotate-90",
						)}
					/>
					<HostIcon className="size-3 shrink-0 text-muted-foreground" />
					<span
						className={cn(
							"size-1.5 shrink-0 rounded-full",
							host.isOnline ? "bg-emerald-500" : "bg-muted-foreground/40",
						)}
					/>
					<span className="truncate">{host.hostName}</span>
					<span className="ml-auto shrink-0 rounded bg-muted/60 px-1.5 py-0.25 font-mono text-[10px] text-muted-foreground">
						{host.workspaceCount}
					</span>
				</button>
				{!isCollapsed && (
					<SidebarHostGroupProvider value={host.hostId}>
						<div className="pl-1">{renderProjects(host.projects)}</div>
					</SidebarHostGroupProvider>
				)}
			</div>
		);
	});
}
