import type { WorkspaceStore } from "@superset/panes";
import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { cn } from "@superset/ui/utils";
import { useWorkspaceClient } from "@superset/workspace-client";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, ExternalLink, RefreshCw } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { useLocalHostService } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider";
import type { StoreApi } from "zustand/vanilla";
import { useChatWiring } from "../../../../hooks/usePaneRegistry/components/ChatSession/hooks/useSessionClient";
import type { ChatPaneData, PaneViewerData } from "../../../../types";
import { MenuGroup } from "../MenuGroup";

const MAGPIE_TARGET_STORAGE_KEY = "superset-magpie-target";
const DEFAULT_VISIBLE_ROWS = 5;

function formatTokens(n: number): string {
	if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
	if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}K`;
	return String(n);
}

function formatDurationMs(ms: number): string {
	if (ms <= 0) return "—";
	if (ms >= 60_000) {
		const m = Math.floor(ms / 60_000);
		const s = Math.round((ms % 60_000) / 1000);
		return `${m}m${s}s`;
	}
	if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
	return `${Math.round(ms)}ms`;
}

function formatUsd(usd: number): string {
	if (usd <= 0) return "$0";
	if (usd < 0.01) return `$${usd.toFixed(4)}`;
	if (usd < 1) return `$${usd.toFixed(3)}`;
	return `$${usd.toFixed(2)}`;
}

function formatClock(iso: string): string {
	if (!iso) return "";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "";
	const hh = String(d.getHours()).padStart(2, "0");
	const mm = String(d.getMinutes()).padStart(2, "0");
	const ss = String(d.getSeconds()).padStart(2, "0");
	return `${hh}:${mm}:${ss}`;
}

function shortModelName(model: string): string {
	return model
		.replace(/^claude-/, "")
		.replace(/^maso-cowork\/maso\//, "")
		.replace(/^llmbox\//, "");
}

function extractActiveChatInfo(state: WorkspaceStore<PaneViewerData>): {
	sessionId: string | null;
	agentSessionId: string | null;
} {
	const activeTab = state.tabs.find((tab) => tab.id === state.activeTabId);
	if (!activeTab) return { sessionId: null, agentSessionId: null };
	const activePane = activeTab.activePaneId
		? activeTab.panes[activeTab.activePaneId]
		: undefined;
	const candidates = activePane
		? [activePane, ...Object.values(activeTab.panes)]
		: Object.values(activeTab.panes);
	for (const pane of candidates) {
		if (!pane || (pane.kind !== "chat-v3" && pane.kind !== "chat")) continue;
		const data = pane.data as ChatPaneData | undefined;
		if (!data) continue;
		return {
			sessionId: data.sessionId ?? null,
			agentSessionId: data.agent?.sessionId ?? null,
		};
	}
	return { sessionId: null, agentSessionId: null };
}

interface SessionModelUsageSectionProps {
	workspaceId: string;
	hostId: string;
	store: StoreApi<WorkspaceStore<PaneViewerData>>;
	enabled: boolean;
}

export function SessionModelUsageSection({
	workspaceId,
	hostId,
	store,
	enabled,
}: SessionModelUsageSectionProps) {
	const navigate = useNavigate();
	const { machineId } = useLocalHostService();
	const { hostUrl } = useWorkspaceClient();
	const { transport } = useChatWiring();

	const [collapsed, setCollapsed] = useState(false);
	const [scope, setScope] = useState<"tab" | "workspace">("tab");
	const [showAllRows, setShowAllRows] = useState(false);
	const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

	const activeChatKey = useSyncExternalStore(
		store.subscribe,
		() => {
			const info = extractActiveChatInfo(store.getState());
			return `${info.sessionId ?? ""}|${info.agentSessionId ?? ""}`;
		},
		() => "|",
	);
	const [activeSessionId, activeAgentSessionId] = useMemo(() => {
		const [s, a] = activeChatKey.split("|");
		return [s || null, a || null];
	}, [activeChatKey]);

	const target: "devbox" | "local" =
		machineId && hostId === machineId ? "local" : "devbox";

	const savedSessionsQuery = useQuery({
		queryKey: ["chat-v3", hostUrl, "history", workspaceId],
		queryFn: () => transport.listSessions({ workspaceId, limit: 200 }),
		enabled,
		staleTime: 10_000,
		refetchOnWindowFocus: false,
	});

	const savedSessions = savedSessionsQuery.data ?? [];
	const activeSavedSession = useMemo(
		() =>
			savedSessions.find(
				(s) =>
					(activeSessionId && s.sessionId === activeSessionId) ||
					(activeAgentSessionId && s.harnessSessionId === activeAgentSessionId),
			) ?? null,
		[savedSessions, activeSessionId, activeAgentSessionId],
	);

	const isAnyRunning = savedSessions.some(
		(s) => s.status === "running" || s.status === "starting",
	);
	const hasMultipleSessions = savedSessions.length > 1;

	const sessionIds = useMemo(() => {
		const ids = new Set<string>();
		if (scope === "workspace") {
			for (const s of savedSessions) {
				if (s.harnessSessionId) ids.add(s.harnessSessionId);
				if (s.sessionId) ids.add(s.sessionId);
			}
			if (activeAgentSessionId) ids.add(activeAgentSessionId);
			if (activeSessionId) ids.add(activeSessionId);
		} else {
			if (activeAgentSessionId) ids.add(activeAgentSessionId);
			if (activeSavedSession?.harnessSessionId) {
				ids.add(activeSavedSession.harnessSessionId);
			}
			if (activeSessionId) ids.add(activeSessionId);
		}
		return [...ids].slice(0, 20);
	}, [
		scope,
		savedSessions,
		activeAgentSessionId,
		activeSessionId,
		activeSavedSession,
	]);

	const usageQuery = electronTrpc.localWebApps.magpieSessionUsage.useQuery(
		{ target, sessionIds, period: "30d" },
		{
			enabled: enabled && !collapsed && sessionIds.length > 0,
			staleTime: isAnyRunning ? 3_000 : 15_000,
			refetchInterval: enabled && !collapsed && isAnyRunning ? 4_000 : false,
			refetchOnWindowFocus: false,
		},
	);

	const data = usageQuery.data;
	const summary = data?.summary;
	const rows = data?.rows ?? [];
	const visibleRows = showAllRows ? rows : rows.slice(0, DEFAULT_VISIBLE_ROWS);

	const handleOpenInMagpie = () => {
		try {
			window.localStorage.setItem(MAGPIE_TARGET_STORAGE_KEY, target);
		} catch {
			// ignore storage errors
		}
		void navigate({ to: "/magpie" });
	};

	const actions = (
		<div className="flex items-center gap-0.5">
			{hasMultipleSessions && !collapsed && (
				<div className="mr-0.5 inline-flex items-center rounded border border-border/50 bg-muted/40 p-0.5 text-[10px]">
					<button
						type="button"
						onClick={() => setScope("tab")}
						className={cn(
							"rounded-xs px-1 py-0.25 transition-colors",
							scope === "tab"
								? "bg-background text-foreground"
								: "text-muted-foreground hover:text-foreground",
						)}
					>
						本标签
					</button>
					<button
						type="button"
						onClick={() => setScope("workspace")}
						className={cn(
							"rounded-xs px-1 py-0.25 transition-colors",
							scope === "workspace"
								? "bg-background text-foreground"
								: "text-muted-foreground hover:text-foreground",
						)}
					>
						工作区
					</button>
				</div>
			)}
			<button
				type="button"
				aria-label="刷新模型调用统计"
				title="刷新模型调用统计"
				onClick={() => {
					void savedSessionsQuery.refetch();
					void usageQuery.refetch();
				}}
				className="flex size-5 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
			>
				<SpinningIcon
					icon={RefreshCw}
					className={cn(
						"size-3",
						(usageQuery.isFetching || savedSessionsQuery.isFetching) &&
							"animate-spin",
					)}
				/>
			</button>
		</div>
	);

	return (
		<MenuGroup
			title="模型调用"
			count={summary?.calls ?? 0}
			actions={actions}
			collapse={{ collapsed, onChange: setCollapsed }}
		>
			<div className="space-y-1.5 px-1.5 pb-1">
				{sessionIds.length === 0 ? (
					<div className="px-1 py-1 text-[11px] text-muted-foreground/70">
						当前标签暂无关联会话
					</div>
				) : usageQuery.isLoading && !data ? (
					<div className="px-1 py-1 text-[11px] text-muted-foreground/70">
						正在读取 Magpie 记录...
					</div>
				) : data && !data.ok ? (
					<div className="px-1 py-1 text-[11px] text-amber-500/90">
						{data.error ?? "Magpie 暂不可用"}
					</div>
				) : !summary || summary.calls === 0 ? (
					<div className="px-1 py-1 text-[11px] text-muted-foreground/70">
						本会话暂无 Magpie 模型调用记录
					</div>
				) : (
					<>
						{/* Compact 2x2 KPI grid */}
						<div className="grid grid-cols-2 gap-1">
							<div className="rounded-md border border-border/50 bg-muted/25 px-2 py-1">
								<div className="text-[10px] text-muted-foreground/80">
									请求 · Token
								</div>
								<div className="truncate font-mono text-[11px] font-medium text-foreground">
									{summary.calls} 次 ·{" "}
									{formatTokens(
										summary.totalInputTokens + summary.totalOutputTokens,
									)}
								</div>
							</div>
							<div className="rounded-md border border-border/50 bg-muted/25 px-2 py-1">
								<div className="text-[10px] text-muted-foreground/80">
									预估费用
								</div>
								<div className="truncate font-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
									{formatUsd(summary.totalCostUsd)}
								</div>
							</div>
							<div className="rounded-md border border-border/50 bg-muted/25 px-2 py-1">
								<div className="text-[10px] text-muted-foreground/80">
									缓存命中率
								</div>
								<div className="truncate font-mono text-[11px] font-medium text-foreground">
									{summary.cacheHitRate !== null
										? `${(summary.cacheHitRate * 100).toFixed(1)}%`
										: "—"}
								</div>
							</div>
							<div className="rounded-md border border-border/50 bg-muted/25 px-2 py-1">
								<div className="text-[10px] text-muted-foreground/80">
									首字 · 速度
								</div>
								<div className="truncate font-mono text-[11px] font-medium text-foreground">
									{summary.avgTtftMs !== null
										? formatDurationMs(summary.avgTtftMs)
										: "—"}
									{summary.avgTokensPerSec !== null
										? ` · ${Math.round(summary.avgTokensPerSec)} t/s`
										: ""}
								</div>
							</div>
						</div>

						{/* Model breakdown pills when multiple models used */}
						{summary.models.length > 0 && (
							<div className="flex flex-wrap gap-1">
								{summary.models.map((m) => (
									<span
										key={m.model}
										title={m.model}
										className="inline-flex max-w-full items-center gap-1 rounded bg-muted/50 px-1.5 py-0.25 font-mono text-[10px] text-muted-foreground"
									>
										<span className="truncate">{shortModelName(m.model)}</span>
										<span className="shrink-0 text-foreground/80">
											×{m.calls}
										</span>
									</span>
								))}
							</div>
						)}

						{/* Recent requests list */}
						<div className="space-y-0.5 pt-0.5">
							{visibleRows.map((row) => {
								const isExpanded = expandedRowId === row.id;
								const isOk = row.status >= 200 && row.status < 400;
								return (
									<div
										key={row.id}
										className="rounded-md border border-transparent transition-colors hover:border-border/50 hover:bg-muted/30"
									>
										<button
											type="button"
											onClick={() =>
												setExpandedRowId(isExpanded ? null : row.id)
											}
											className="flex w-full flex-col gap-0.5 px-1.5 py-1 text-left"
										>
											<div className="flex w-full items-center gap-1.5 text-[11px]">
												<span
													className={cn(
														"size-1.5 shrink-0 rounded-full",
														isOk ? "bg-emerald-500" : "bg-red-500",
													)}
												/>
												<span className="min-w-0 flex-1 truncate font-medium text-foreground/90">
													{shortModelName(row.model)}
												</span>
												<span className="shrink-0 font-mono text-[10px] text-emerald-700/90 dark:text-emerald-400/90">
													{formatUsd(row.costUsd)}
												</span>
												<span className="shrink-0 font-mono text-[10px] text-muted-foreground/70">
													{formatClock(row.time)}
												</span>
											</div>
											<div className="flex w-full items-center gap-1.5 pl-3 font-mono text-[10px] text-muted-foreground/80">
												<span className="truncate">
													{formatTokens(row.inputTokens)}→
													{formatTokens(row.outputTokens)}
													{row.cacheHitRate !== null
														? ` · 命中${Math.round(row.cacheHitRate * 100)}%`
														: ""}
													{` · ${formatDurationMs(row.ttftMs)}/${formatDurationMs(row.ms)}`}
												</span>
											</div>
										</button>

										{isExpanded && (
											<div className="space-y-0.5 border-t border-border/40 px-2 py-1.5 font-mono text-[10px] text-muted-foreground">
												<div className="truncate">
													模型:{" "}
													<span className="text-foreground">{row.model}</span>
													{row.effort ? ` (${row.effort})` : ""}
												</div>
												{row.provider && (
													<div className="truncate">
														渠道:{" "}
														<span className="text-foreground">
															{row.provider}
														</span>
													</div>
												)}
												<div className="truncate">
													缓存读/写: {formatTokens(row.cacheReadTokens)} /{" "}
													{formatTokens(row.cacheWriteTokens)}
													{row.reasoningTokens > 0
														? ` · 思考 ${formatTokens(row.reasoningTokens)}`
														: ""}
												</div>
												<div>
													速度:{" "}
													{row.tokensPerSec !== null
														? `${Math.round(row.tokensPerSec)} tok/s`
														: "—"}{" "}
													· HTTP {row.status}
												</div>
											</div>
										)}
									</div>
								);
							})}
						</div>

						{rows.length > DEFAULT_VISIBLE_ROWS && (
							<button
								type="button"
								onClick={() => setShowAllRows((v) => !v)}
								className="flex w-full items-center justify-center gap-1 rounded py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
							>
								<ChevronDown
									className={cn(
										"size-3 transition-transform",
										showAllRows && "rotate-180",
									)}
								/>
								<span>
									{showAllRows ? "收起记录" : `展开全部 ${rows.length} 条`}
								</span>
							</button>
						)}
					</>
				)}

				<button
					type="button"
					onClick={handleOpenInMagpie}
					className="flex w-full items-center justify-between rounded-md px-1.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
				>
					<span>
						在 Magpie ({target === "devbox" ? "Devbox" : "Mac"}) 查看完整统计
					</span>
					<ExternalLink className="size-3 shrink-0" />
				</button>
			</div>
		</MenuGroup>
	);
}
