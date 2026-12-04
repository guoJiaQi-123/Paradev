import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuSeparator,
	ContextMenuTrigger,
} from "@superset/ui/context-menu";
import { cn } from "@superset/ui/utils";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { useEffect } from "react";
import { LuColumns3, LuMessageSquare } from "react-icons/lu";
import { ChatTab } from "renderer/routes/_authenticated/_dashboard/components/ChatTabs/components/ChatTab";
import { useSessionTabsStore } from "renderer/routes/_authenticated/_dashboard/stores/sessionTabsStore";
import { navigateToWorkspace } from "renderer/routes/_authenticated/_dashboard/utils/workspace-navigation";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { MAX_SPLIT_COLUMNS, parseSplitIds } from "./sessionSplit";

const WORKSPACE_PATH = /^\/workspace\/([^/]+)/;
const SPLIT_PATH = /^\/sessions-split/;

/**
 * Sessions open side by side as tabs in the title bar, browser style. Off
 * until a group opens its sessions as tabs; while on, every session you
 * visit joins the strip, and "同屏" shows them side by side.
 */
export function SessionTabs({ style }: { style?: CSSProperties }) {
	const ids = useSessionTabsStore((state) => state.ids);
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const currentId = WORKSPACE_PATH.exec(pathname)?.[1] ?? null;
	const isSplit = SPLIT_PATH.test(pathname);
	// The raw string, so the selector stays stable between renders.
	const splitRaw = useRouterState({
		select: (state) =>
			SPLIT_PATH.test(state.location.pathname)
				? String((state.location.search as { ids?: unknown }).ids ?? "")
				: "",
	});
	const splitIds = parseSplitIds(splitRaw);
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
	const toggleSplit = () => {
		if (isSplit) {
			const back = splitIds[0] ?? ids[0];
			if (back) go(back);
			return;
		}
		void navigate({
			to: "/sessions-split",
			search: { ids: ids.slice(0, MAX_SPLIT_COLUMNS).join(",") },
		});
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
									isActive={id === currentId || splitIds.includes(id)}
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
			<button
				type="button"
				aria-pressed={isSplit}
				disabled={!isSplit && ids.length < 2}
				onClick={toggleSplit}
				title={
					isSplit
						? "退出同屏"
						: ids.length < 2
							? "至少要两个标签页才能同屏"
							: ids.length > MAX_SPLIT_COLUMNS
								? `把前 ${MAX_SPLIT_COLUMNS} 个标签页并排显示`
								: "把这些会话并排显示在一个屏幕上"
				}
				className={cn(
					"ml-1 flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[12px] text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
					isSplit && "bg-fill-hover text-foreground",
				)}
			>
				<LuColumns3 className="size-3.5" />
				同屏
			</button>
			<div className="mx-1.5 h-4 w-px shrink-0 bg-border" />
		</div>
	);
}
