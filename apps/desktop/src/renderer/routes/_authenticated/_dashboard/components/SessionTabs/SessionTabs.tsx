import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuSeparator,
	ContextMenuTrigger,
} from "@superset/ui/context-menu";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { useEffect } from "react";
import { LuMessageSquare } from "react-icons/lu";
import { ChatTab } from "renderer/routes/_authenticated/_dashboard/components/ChatTabs/components/ChatTab";
import { useSessionTabsStore } from "renderer/routes/_authenticated/_dashboard/stores/sessionTabsStore";
import { navigateToWorkspace } from "renderer/routes/_authenticated/_dashboard/utils/workspace-navigation";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";

const WORKSPACE_PATH = /^\/workspace\/([^/]+)/;

/**
 * Sessions open side by side as tabs in the title bar, browser style. Off
 * until something opens a tab (a group's "open all in tabs", a model
 * battle); while on, every session you visit joins the strip.
 */
export function SessionTabs({ style }: { style?: CSSProperties }) {
	const ids = useSessionTabsStore((state) => state.ids);
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const currentId = WORKSPACE_PATH.exec(pathname)?.[1] ?? null;
	const navigate = useNavigate();
	const { workspaces } = useHostWorkspaces();

	// Keyed on the route only: closing the open tab must not re-add it before
	// the switch to its neighbour lands.
	useEffect(() => {
		if (!currentId) return;
		const { ids: open, open: add } = useSessionTabsStore.getState();
		if (open.length > 0) add([currentId]);
	}, [currentId]);

	if (ids.length === 0) return null;

	const go = (id: string) => {
		void navigateToWorkspace(id, navigate).catch((error: unknown) => {
			console.error("[SessionTabs] navigation failed", id, error);
		});
	};
	const close = (id: string) => {
		const next = useSessionTabsStore.getState().close(id);
		if (id === currentId && next) go(next);
	};
	const closeOthers = (id: string) => {
		useSessionTabsStore.getState().closeOthers(id);
		if (id !== currentId) go(id);
	};

	return (
		<div
			className="flex h-full min-w-0 max-w-[60%] shrink items-center"
			style={style}
		>
			<nav
				aria-label="会话标签页"
				className="hide-scrollbar flex h-full min-w-0 items-center gap-1 overflow-x-auto pl-1.5"
			>
				{ids.map((id) => {
					const label =
						workspaces.find((workspace) => workspace.id === id)?.name ?? "会话";
					return (
						<ContextMenu key={id}>
							<ContextMenuTrigger className="flex h-full shrink-0 items-center">
								<ChatTab
									label={label}
									icon={<LuMessageSquare />}
									isActive={id === currentId}
									onActivate={() => go(id)}
									onClose={() => close(id)}
								/>
							</ContextMenuTrigger>
							<ContextMenuContent>
								<ContextMenuItem onSelect={() => close(id)}>
									关闭标签页
								</ContextMenuItem>
								<ContextMenuItem
									disabled={ids.length < 2}
									onSelect={() => closeOthers(id)}
								>
									关闭其他标签页
								</ContextMenuItem>
								<ContextMenuSeparator />
								<ContextMenuItem
									onSelect={() => useSessionTabsStore.getState().closeAll()}
								>
									关闭全部（收起标签栏）
								</ContextMenuItem>
							</ContextMenuContent>
						</ContextMenu>
					);
				})}
			</nav>
			<div className="mx-1.5 h-4 w-px shrink-0 bg-border" />
		</div>
	);
}
