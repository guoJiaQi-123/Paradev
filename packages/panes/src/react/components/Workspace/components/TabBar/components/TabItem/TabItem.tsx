import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuSeparator,
	ContextMenuTrigger,
} from "@superset/ui/context-menu";
import { useRunAfterMenuClose } from "@superset/ui/hooks/use-run-after-menu-close";
import {
	HEADER_TAB_CLOSE_CLASS,
	headerTabClassName,
} from "@superset/ui/lib/header-controls";
import { OverflowFadeText } from "@superset/ui/overflow-fade-text";
import { toast } from "@superset/ui/sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@superset/ui/tooltip";
import { cn } from "@superset/ui/utils";
import { CopyIcon, PencilIcon, XIcon } from "lucide-react";
import { memo, type ReactNode, useCallback, useRef, useState } from "react";
import { useDrag, useDrop } from "react-dnd";
import type { LayoutNode, Tab } from "../../../../../../../types";
import { usePaneAppearance } from "../../../../../../hooks/usePaneAppearance";
import { usePaneAreaFocused } from "../../../../../../hooks/usePaneAreaFocused";
import type { PaneRegistry } from "../../../../../../types";
import { useTabTitle } from "../../../../utils/useTabTitle";
import { PANE_DRAG_TYPE } from "../../../Tab/components/Pane/components/PaneHeader";
import { TabRenameInput } from "./components/TabRenameInput";

export const TAB_DRAG_TYPE = "tab";

interface TabSessionEntry {
	paneId: string;
	sessionId: string;
	title: string;
	isActive: boolean;
}

function collectLayoutPaneIds(node: LayoutNode, out: string[]): void {
	if (node.type === "pane") {
		out.push(node.paneId);
		return;
	}
	collectLayoutPaneIds(node.first, out);
	collectLayoutPaneIds(node.second, out);
}

function extractTabSessions<TData>(tab: Tab<TData>): TabSessionEntry[] {
	const orderedIds: string[] = [];
	collectLayoutPaneIds(tab.layout, orderedIds);
	for (const id of Object.keys(tab.panes)) {
		if (!orderedIds.includes(id)) orderedIds.push(id);
	}
	const results: TabSessionEntry[] = [];
	for (const paneId of orderedIds) {
		const pane = tab.panes[paneId];
		if (!pane || typeof pane.data !== "object" || pane.data === null) continue;
		const data = pane.data as {
			sessionId?: unknown;
			agentSession?: { id?: unknown };
			chatTitle?: unknown;
		};
		const sessionId =
			typeof data.sessionId === "string" && data.sessionId.trim()
				? data.sessionId.trim()
				: typeof data.agentSession?.id === "string" &&
						data.agentSession.id.trim()
					? data.agentSession.id.trim()
					: null;
		if (!sessionId) continue;
		const title =
			pane.titleOverride?.trim() ||
			(typeof data.chatTitle === "string" && data.chatTitle.trim()) ||
			"Chat";
		results.push({
			paneId,
			sessionId,
			title,
			isActive: paneId === tab.activePaneId,
		});
	}
	return results;
}

interface TabItemProps<TData> {
	tab: Tab<TData>;
	tabs: Tab<TData>[];
	store?: unknown;
	registry: PaneRegistry<TData>;
	index: number;
	isActive: boolean;
	onSelect: (tabId: string) => void;
	onClose: (tabId: string) => void;
	onCloseOthers: (tabId: string) => void;
	onCloseAll: () => void;
	onRename?: (tabId: string, title: string | undefined) => void;
	onClick?: (tab: Tab<TData>) => void;
	isPreview?: boolean;
	renderIcon?: (tab: Tab<TData>) => ReactNode;
	renderAccessory?: (tab: Tab<TData>) => ReactNode;
}

function TabItemContent<TData>({
	tab,
	tabs,
	store,
	registry,
	index,
	isActive,
	onSelect,
	onClose,
	onCloseOthers,
	onCloseAll,
	onRename,
	onClick,
	isPreview = false,
	renderIcon,
	renderAccessory,
}: TabItemProps<TData>) {
	const icon = renderIcon?.(tab);
	const accessory = renderAccessory?.(tab);
	const { t } = useLingui();
	const isCards = usePaneAppearance() === "cards";
	const isAreaFocused = usePaneAreaFocused();
	const [isEditing, setIsEditing] = useState(false);
	const [editValue, setEditValue] = useState("");
	const title = useTabTitle(tab, tabs, registry);
	const tabSessions = extractTabSessions(tab);
	const { runAfterClose, onCloseAutoFocus } = useRunAfterMenuClose();

	const startEditing = () => {
		setEditValue(title);
		setIsEditing(true);
	};

	const stopEditing = () => {
		setIsEditing(false);
	};

	const saveEdit = () => {
		const nextTitle = editValue.trim();
		if (nextTitle.length === 0) {
			onRename?.(tab.id, undefined);
		} else if (nextTitle !== title) {
			onRename?.(tab.id, nextTitle);
		}
		stopEditing();
	};

	const nodeRef = useRef<HTMLDivElement>(null);

	const [{ isDragging }, connectDrag] = useDrag(
		() => ({
			type: TAB_DRAG_TYPE,
			item: { tabId: tab.id, index, store },
			collect: (monitor) => ({
				isDragging: monitor.isDragging(),
			}),
		}),
		[tab.id, index, store],
	);

	// Existing pane-to-tab drop (hovering a pane over a tab switches to it)
	const [{ isOver: isPaneOver }, connectPaneDrop] = useDrop(
		() => ({
			accept: PANE_DRAG_TYPE,
			hover: () => {
				if (!isActive) onSelect(tab.id);
			},
			collect: (monitor) => ({
				isOver: monitor.isOver(),
			}),
		}),
		[isActive, onSelect, tab.id],
	);

	const setRef = useCallback(
		(node: HTMLDivElement | null) => {
			(nodeRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
			connectDrag(node);
			connectPaneDrop(node);
		},
		[connectDrag, connectPaneDrop],
	);

	return (
		<ContextMenu>
			<ContextMenuTrigger asChild>
				{/* biome-ignore lint/a11y/noStaticElementInteractions: clicking a tab selects it */}
				{/* biome-ignore lint/a11y/useKeyWithClickEvents: tabs are pointer-driven; keyboard nav is out of scope here */}
				<div
					ref={setRef}
					className={cn(
						isCards
							? cn(headerTabClassName(isActive), "group relative w-full")
							: cn(
									"group relative flex h-full w-full items-center rounded-t-md transition-colors",
									isActive
										? "border border-border/70 border-b-transparent bg-background text-foreground"
										: "border border-transparent border-b-border text-muted-foreground/70 hover:bg-muted/40 hover:text-muted-foreground",
								),
						isActive && !isAreaFocused && "text-muted-foreground",
						isPaneOver && "bg-primary/5",
						isDragging && "opacity-30",
					)}
					// Select on click, not mousedown: the browser suppresses click after a
					// drag, so starting a drag (reorder, or merging a tab into a pane) no
					// longer switches the active tab mid-gesture.
					onClick={() => {
						onSelect(tab.id);
						onClick?.(tab);
					}}
				>
					{isEditing ? (
						<div className="flex h-full w-full shrink-0 items-center px-2">
							<TabRenameInput
								className="w-full min-w-0 rounded border border-border bg-background px-1 py-0.5 text-xs text-foreground outline-none focus:border-ring"
								maxLength={64}
								onCancel={stopEditing}
								onChange={setEditValue}
								onSubmit={saveEdit}
								value={editValue}
							/>
						</div>
					) : (
						<>
							<Tooltip
								delayDuration={500}
								open={isDragging ? false : undefined}
							>
								<TooltipTrigger asChild>
									{/* biome-ignore lint/a11y/noStaticElementInteractions: tab selection is handled by the wrapper's mousedown; this title element is intentionally a non-focusable div so clicking a tab never steals focus from the active pane (issue #4967) */}
									<div
										className={cn(
											"flex h-full min-w-0 flex-1 items-center gap-1.5 pr-1 text-left text-xs transition-colors",
											isCards ? "pl-2.5" : "pl-3",
										)}
										onAuxClick={(event) => {
											if (event.button === 1) {
												event.preventDefault();
												onClose(tab.id);
											}
										}}
										onDoubleClick={onRename ? startEditing : undefined}
									>
										{icon && <span className="shrink-0">{icon}</span>}
										<OverflowFadeText
											className={cn("flex-1", isPreview && "italic")}
										>
											{title}
										</OverflowFadeText>
									</div>
								</TooltipTrigger>
								<TooltipContent side="bottom">{title}</TooltipContent>
							</Tooltip>
							<div
								className={cn(
									"relative flex h-full shrink-0 items-center justify-center",
									isCards ? "mr-1 w-4" : "w-7",
								)}
							>
								{accessory && (
									<span className="pointer-events-none absolute inset-0 flex items-center justify-center leading-none opacity-100 transition-opacity group-hover:opacity-0 group-focus-within:opacity-0">
										{accessory}
									</span>
								)}
								{isCards ? (
									<button
										aria-label={t({ message: `Close ${title}` })}
										className={cn(
											HEADER_TAB_CLOSE_CLASS,
											"pointer-events-none cursor-pointer opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100",
										)}
										onClick={(event) => {
											event.stopPropagation();
											onClose(tab.id);
										}}
										onMouseDown={(event) => {
											event.preventDefault();
											event.stopPropagation();
										}}
										type="button"
									>
										<XIcon className="size-3" />
									</button>
								) : (
									<Button
										aria-label={t({ message: `Close ${title}` })}
										className={cn(
											"pointer-events-none size-5 cursor-pointer text-current opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100",
											isActive ? "hover:bg-muted" : "hover:bg-foreground/10",
										)}
										onClick={(event) => {
											event.stopPropagation();
											onClose(tab.id);
										}}
										onMouseDown={(event) => {
											event.preventDefault();
											event.stopPropagation();
										}}
										size="icon"
										type="button"
										variant="ghost"
									>
										<XIcon className="size-3.5" />
									</Button>
								)}
							</div>
						</>
					)}
				</div>
			</ContextMenuTrigger>
			<ContextMenuContent onCloseAutoFocus={onCloseAutoFocus}>
				{onRename && (
					<>
						<ContextMenuItem onSelect={() => runAfterClose(startEditing)}>
							<PencilIcon className="mr-2 size-4" />
							<Trans>Rename</Trans>
						</ContextMenuItem>
						<ContextMenuSeparator />
					</>
				)}
				{tabSessions.length === 1 && tabSessions[0] && (
					<>
						<ContextMenuItem
							onSelect={() => {
								const sid = tabSessions[0]?.sessionId;
								if (!sid) return;
								void navigator.clipboard.writeText(sid);
								toast.success("已复制 Session ID", {
									description: sid,
								});
							}}
						>
							<CopyIcon className="mr-2 size-4 shrink-0" />
							<div className="flex min-w-0 max-w-[220px] flex-col">
								<span>复制 Session ID</span>
								<span className="truncate font-mono text-[10px] text-muted-foreground">
									{tabSessions[0].sessionId}
								</span>
							</div>
						</ContextMenuItem>
						<ContextMenuSeparator />
					</>
				)}
				{tabSessions.length > 1 && (
					<>
						{tabSessions.map((entry, idx) => (
							<ContextMenuItem
								key={entry.paneId}
								onSelect={() => {
									void navigator.clipboard.writeText(entry.sessionId);
									toast.success(`已复制 Session ID（${entry.title}）`, {
										description: entry.sessionId,
									});
								}}
							>
								<CopyIcon className="mr-2 size-4 shrink-0" />
								<div className="flex min-w-0 max-w-[240px] flex-col">
									<span className="flex items-center gap-1.5 truncate">
										<span className="truncate">
											复制 #{idx + 1} · {entry.title}
										</span>
										{entry.isActive && (
											<span className="shrink-0 rounded bg-primary/15 px-1 py-0.2 text-[10px] text-primary">
												当前
											</span>
										)}
									</span>
									<span className="truncate font-mono text-[10px] text-muted-foreground">
										{entry.sessionId}
									</span>
								</div>
							</ContextMenuItem>
						))}
						<ContextMenuSeparator />
					</>
				)}
				<ContextMenuItem onSelect={() => onClose(tab.id)}>
					<XIcon className="mr-2 size-4" />
					<Trans>Close</Trans>
				</ContextMenuItem>
				<ContextMenuItem onSelect={() => onCloseOthers(tab.id)}>
					<Trans>Close Others</Trans>
				</ContextMenuItem>
				<ContextMenuItem onSelect={onCloseAll}>
					<Trans>Close All</Trans>
				</ContextMenuItem>
			</ContextMenuContent>
		</ContextMenu>
	);
}

export const TabItem = memo(TabItemContent) as typeof TabItemContent;
