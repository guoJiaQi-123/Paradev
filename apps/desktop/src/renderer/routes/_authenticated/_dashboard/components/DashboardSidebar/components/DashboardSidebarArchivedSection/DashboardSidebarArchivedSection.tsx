import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuSeparator,
	ContextMenuTrigger,
} from "@superset/ui/context-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@superset/ui/tooltip";
import { cn } from "@superset/ui/utils";
import { useNavigate } from "@tanstack/react-router";
import { HiChevronRight } from "react-icons/hi2";
import {
	LuArchive,
	LuArchiveRestore,
	LuLaptop,
	LuServer,
	LuTrash2,
} from "react-icons/lu";
import { navigateToWorkspace } from "renderer/routes/_authenticated/_dashboard/utils/workspace-navigation";
import { ProjectThumbnail } from "renderer/routes/_authenticated/components/ProjectThumbnail";
import { useDeleteWorkspaceIntent } from "renderer/stores/delete-workspace-intent";
import { useSidebarSectionsCollapseStore } from "renderer/stores/sidebar-sections-collapse";
import type { DashboardSidebarArchivedWorkspace } from "../../types";

interface DashboardSidebarArchivedSectionProps {
	workspaces: DashboardSidebarArchivedWorkspace[];
	activeWorkspaceId: string | null;
	onRestore: (workspaceId: string, projectId: string | null) => void;
}

export function DashboardSidebarArchivedSection({
	workspaces,
	activeWorkspaceId,
	onRestore,
}: DashboardSidebarArchivedSectionProps) {
	const navigate = useNavigate();
	const isCollapsed = useSidebarSectionsCollapseStore(
		(s) => s.collapsed.archived ?? true,
	);
	const toggle = useSidebarSectionsCollapseStore((s) => s.toggle);

	const handleDelete = (workspace: DashboardSidebarArchivedWorkspace) => {
		useDeleteWorkspaceIntent.getState().request({
			workspaceId: workspace.id,
			workspaceName: workspace.name || workspace.branch,
		});
	};

	return (
		<div className="mt-3 pb-2">
			<button
				type="button"
				onClick={() => toggle("archived")}
				className="group flex h-7 w-full shrink-0 items-center gap-1.5 pl-4 pr-3 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
			>
				<LuArchive className="size-3.5 shrink-0" />
				<span className="min-w-0 truncate text-left">已归档</span>
				{workspaces.length > 0 && (
					<span className="rounded-full bg-muted px-1.5 py-0.2 font-mono text-[10px] tabular-nums text-muted-foreground">
						{workspaces.length}
					</span>
				)}
				<div className="min-w-0 flex-1" />
				<HiChevronRight
					className={cn(
						"size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
						!isCollapsed && "rotate-90",
					)}
				/>
			</button>

			{!isCollapsed && (
				<div className="mt-0.5 space-y-0.5">
					{workspaces.length === 0 ? (
						<div className="px-4 py-1.5 text-xs text-muted-foreground/60">
							暂无已归档会话
						</div>
					) : (
						workspaces.map((workspace) => {
							const isActive = activeWorkspaceId === workspace.id;
							const displayName = workspace.name || workspace.branch;
							const HostIcon = workspace.isLocalHost ? LuLaptop : LuServer;
							return (
								<ContextMenu key={workspace.id}>
									<ContextMenuTrigger asChild>
										{/* biome-ignore lint/a11y/useSemanticElements: row nests action buttons */}
										<div
											role="button"
											tabIndex={0}
											onClick={() => {
												onRestore(workspace.id, workspace.projectId);
												void navigateToWorkspace(workspace.id, navigate);
											}}
											onKeyDown={(event) => {
												if (event.key === "Enter" || event.key === " ") {
													event.preventDefault();
													onRestore(workspace.id, workspace.projectId);
													void navigateToWorkspace(workspace.id, navigate);
												}
											}}
											className={cn(
												"group mx-2 flex h-7 cursor-pointer items-center gap-2 rounded-md pl-2 pr-1.5 text-sm text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground",
												isActive && "bg-fill-selected text-foreground",
											)}
										>
											{workspace.projectName ? (
												<ProjectThumbnail
													projectName={workspace.projectName}
													iconUrl={workspace.projectIconUrl}
													color={workspace.projectColor}
													className="size-4 shrink-0 opacity-75"
												/>
											) : (
												<LuArchive className="size-3.5 shrink-0 opacity-60" />
											)}
											<span className="min-w-0 flex-1 truncate text-[13px]">
												{workspace.projectName ? (
													<>
														<span className="text-muted-foreground/70">
															{workspace.projectName}/
														</span>
														{displayName}
													</>
												) : (
													displayName
												)}
											</span>
											<span
												title={workspace.hostName}
												className="inline-flex max-w-[84px] shrink-0 items-center gap-1 rounded bg-muted/60 px-1.5 py-0.25 text-[10px] text-muted-foreground/85 group-hover:hidden group-focus-within:hidden"
											>
												<HostIcon className="size-2.5 shrink-0" />
												<span className="truncate">{workspace.hostName}</span>
											</span>
											<div className="hidden shrink-0 items-center gap-0.5 group-hover:flex group-focus-within:flex">
												<Tooltip delayDuration={300}>
													<TooltipTrigger asChild>
														<button
															type="button"
															aria-label="取消归档"
															onClick={(event) => {
																event.stopPropagation();
																onRestore(workspace.id, workspace.projectId);
															}}
															className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
														>
															<LuArchiveRestore className="size-3.5" />
														</button>
													</TooltipTrigger>
													<TooltipContent side="top">取消归档</TooltipContent>
												</Tooltip>
												<Tooltip delayDuration={300}>
													<TooltipTrigger asChild>
														<button
															type="button"
															aria-label="永久删除"
															onClick={(event) => {
																event.stopPropagation();
																handleDelete(workspace);
															}}
															className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-foreground/10 hover:text-destructive"
														>
															<LuTrash2 className="size-3.5" />
														</button>
													</TooltipTrigger>
													<TooltipContent side="top">永久删除</TooltipContent>
												</Tooltip>
											</div>
										</div>
									</ContextMenuTrigger>
									<ContextMenuContent>
										<ContextMenuItem
											onSelect={() => {
												onRestore(workspace.id, workspace.projectId);
												void navigateToWorkspace(workspace.id, navigate);
											}}
										>
											<LuArchiveRestore className="mr-2 size-4" />
											取消归档并打开
										</ContextMenuItem>
										<ContextMenuItem
											onSelect={() =>
												onRestore(workspace.id, workspace.projectId)
											}
										>
											<LuArchiveRestore className="mr-2 size-4" />
											取消归档
										</ContextMenuItem>
										<ContextMenuSeparator />
										<ContextMenuItem
											className="text-destructive focus:text-destructive"
											onSelect={() => handleDelete(workspace)}
										>
											<LuTrash2 className="mr-2 size-4 text-destructive" />
											永久删除
										</ContextMenuItem>
									</ContextMenuContent>
								</ContextMenu>
							);
						})
					)}
				</div>
			)}
		</div>
	);
}
