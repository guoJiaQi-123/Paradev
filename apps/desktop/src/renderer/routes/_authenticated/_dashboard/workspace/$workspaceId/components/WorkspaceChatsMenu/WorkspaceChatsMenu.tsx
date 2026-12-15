import { presetForAcpHarness } from "@superset/chat/core";
import type { WorkspaceStore } from "@superset/panes";
import { AGENT_IDENTITY_LABELS } from "@superset/shared/agent-catalog";
import { Input } from "@superset/ui/input";
import { HEADER_ICON_STROKE_WIDTH } from "@superset/ui/lib/header-controls";
import { Popover, PopoverContent, PopoverTrigger } from "@superset/ui/popover";
import { toast } from "@superset/ui/sonner";
import { cn } from "@superset/ui/utils";
import { workspaceTrpc } from "@superset/workspace-client";
import { ChevronDown, ChevronRight, MessagesSquare } from "lucide-react";
import { useMemo, useState } from "react";
import { useWorkspaceEvent } from "renderer/hooks/host-service/useWorkspaceEvent";
import type { StoreApi } from "zustand/vanilla";
import type { PaneViewerData } from "../../types";
import { focusChatSession } from "../../utils/focusChatSession";
import { ChatsMenuRow } from "./components/ChatsMenuRow";
import { useOpenChatTabs } from "./hooks/useOpenChatTabs";
import { type ChatEntry, groupChats } from "./utils/groupChats";

type PaneStore = StoreApi<WorkspaceStore<PaneViewerData>>;

const CHIP_CLASS =
	"rounded-full px-2 py-0.5 text-[11px] transition-colors hover:bg-fill-hover";

/** Every chat of the workspace, whatever its agent, open or closed. */
export function WorkspaceChatsMenu({
	workspaceId,
	store,
	linkedStores,
}: {
	workspaceId: string;
	store: PaneStore;
	linkedStores: readonly PaneStore[];
}) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const [harness, setHarness] = useState<string | null>(null);
	const [showArchived, setShowArchived] = useState(false);
	const utils = workspaceTrpc.useUtils();
	const overview = workspaceTrpc.sessions.overview.useQuery(
		{ workspaceId },
		{ staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
	);
	const refresh = () =>
		void utils.sessions.overview.invalidate({ workspaceId });
	useWorkspaceEvent("chat:sessions-changed", workspaceId, refresh);
	const setMarks = workspaceTrpc.sessions.setMarks.useMutation({
		onSettled: refresh,
		onError: () => toast.error("没能保存，请重试"),
	});
	const stores = useMemo(() => [store, ...linkedStores], [store, linkedStores]);
	const tabs = useOpenChatTabs(stores);
	const entries = overview.data ?? [];
	const harnesses = useMemo(
		() => [...new Set(entries.map((entry) => entry.harness))],
		[entries],
	);
	if (overview.isError) return null;

	const all = groupChats(entries, { isOpen: tabs.isOpen });
	const count = all.pinned.length + all.open.length + all.closed.length;
	const groups = groupChats(entries, { isOpen: tabs.isOpen, query, harness });

	const mark = (
		entry: ChatEntry,
		change: { archived?: boolean; pinned?: boolean },
	) =>
		setMarks.mutate({ workspaceId, sessionIds: [entry.sessionId], ...change });

	const openChat = (entry: ChatEntry) => {
		const presetId = presetForAcpHarness(entry.harness);
		if (!presetId) return;
		if (entry.archivedAt !== null) mark(entry, { archived: false });
		focusChatSession({
			store,
			linkedStores,
			session: {
				sessionId: entry.sessionId,
				presetId,
				harnessSessionId: entry.harnessSessionId ?? undefined,
				terminalId: entry.terminalId ?? undefined,
				title: entry.title ?? undefined,
			},
		});
		setOpen(false);
	};

	const toggleArchive = (entry: ChatEntry) => {
		const archived = entry.archivedAt === null;
		const pane = archived ? tabs.find(entry) : null;
		pane?.store
			.getState()
			.closePane({ tabId: pane.tabId, paneId: pane.paneId });
		mark(entry, { archived });
	};

	const copyId = (entry: ChatEntry) => {
		void navigator.clipboard.writeText(entry.sessionId);
		toast.success("已复制会话编号", { description: entry.sessionId });
	};

	const renderRows = (rows: ChatEntry[]) =>
		rows.map((entry) => (
			<ChatsMenuRow
				key={entry.key}
				entry={entry}
				isOpen={tabs.isOpen(entry)}
				onOpen={() => openChat(entry)}
				onTogglePin={() => mark(entry, { pinned: entry.pinnedAt === null })}
				onToggleArchive={() => toggleArchive(entry)}
				onCopyId={() => copyId(entry)}
			/>
		));

	const sections = [
		{ label: "置顶", rows: groups.pinned },
		{ label: "打开中", rows: groups.open },
		{ label: "已关闭", rows: groups.closed },
	].filter((section) => section.rows.length > 0);
	const nothing =
		sections.length === 0 &&
		groups.archived.length === 0 &&
		!overview.isPending;

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					title="本工作区的全部会话"
					className={cn(
						"no-drag flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground",
						open && "bg-fill-hover text-foreground",
					)}
				>
					<MessagesSquare
						className="size-4"
						strokeWidth={HEADER_ICON_STROKE_WIDTH}
					/>
					{count > 0 && (
						<span className="text-[11px] tabular-nums">{count}</span>
					)}
				</button>
			</PopoverTrigger>
			<PopoverContent align="end" className="w-[360px] p-0">
				<div className="space-y-2 border-b p-2">
					<Input
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						placeholder="搜索标题或第一句话"
						className="h-7 text-xs"
					/>
					{harnesses.length > 1 && (
						<div className="flex flex-wrap gap-1">
							{[null, ...harnesses].map((value) => {
								const presetId = value ? presetForAcpHarness(value) : null;
								const label = presetId
									? (AGENT_IDENTITY_LABELS[
											presetId as keyof typeof AGENT_IDENTITY_LABELS
										] ?? presetId)
									: "全部";
								return (
									<button
										key={value ?? "all"}
										type="button"
										onClick={() => setHarness(value)}
										className={cn(
											CHIP_CLASS,
											harness === value
												? "bg-fill-hover text-foreground"
												: "text-muted-foreground",
										)}
									>
										{label}
									</button>
								);
							})}
						</div>
					)}
				</div>
				<div className="max-h-[420px] overflow-y-auto p-1">
					{sections.map((section) => (
						<div key={section.label} className="pb-1">
							<div className="px-2 pt-1.5 pb-1 text-[11px] text-muted-foreground">
								{section.label}
							</div>
							{renderRows(section.rows)}
						</div>
					))}
					{groups.archived.length > 0 && (
						<div className="pb-1">
							<button
								type="button"
								onClick={() => setShowArchived((value) => !value)}
								className="flex w-full items-center gap-1 px-2 pt-1.5 pb-1 text-[11px] text-muted-foreground hover:text-foreground"
							>
								{showArchived ? (
									<ChevronDown className="size-3" />
								) : (
									<ChevronRight className="size-3" />
								)}
								已归档 {groups.archived.length}
							</button>
							{showArchived && renderRows(groups.archived)}
						</div>
					)}
					{nothing && (
						<div className="px-2 py-6 text-center text-muted-foreground text-xs">
							{query || harness ? "没有匹配的会话" : "这个工作区还没有聊天"}
						</div>
					)}
					{groups.hiddenEmpty > 0 && (
						<div className="px-2 pt-1 pb-1.5 text-[11px] text-muted-foreground">
							已隐藏 {groups.hiddenEmpty} 个没发过消息的空聊天
						</div>
					)}
				</div>
			</PopoverContent>
		</Popover>
	);
}
