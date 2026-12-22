import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { Popover, PopoverContent, PopoverTrigger } from "@superset/ui/popover";
import { cn } from "@superset/ui/utils";
import { createFileRoute } from "@tanstack/react-router";
import {
	ChevronsDownUp,
	ChevronsUpDown,
	Gauge,
	RefreshCw,
	RotateCcw,
	SlidersHorizontal,
} from "lucide-react";
import { useState } from "react";
import { SortableResourceList } from "renderer/components/ResourceQuota/SortableResourceBoard";
import { TitleBarConfigPanel } from "renderer/components/ResourceQuota/TitleBarConfigPanel";
import { useResourceQuotaData } from "renderer/components/ResourceQuota/useResourceQuotaData";
import { formatUpdatedAgo } from "renderer/components/ResourceQuota/utils";
import { PageHeader } from "renderer/routes/_authenticated/_dashboard/components/PageHeader";
import { useResourceQuotaStore } from "renderer/stores/resource-quota";

export const Route = createFileRoute("/_authenticated/_dashboard/quota/")({
	component: QuotaBoardPage,
});

function QuotaBoardPage() {
	const [configOpen, setConfigOpen] = useState(false);
	const showUsed = useResourceQuotaStore((s) => s.showUsed);
	const collapsedIds = useResourceQuotaStore((s) => s.collapsedIds);
	const toggleShowUsed = useResourceQuotaStore((s) => s.toggleShowUsed);
	const setAllCollapsed = useResourceQuotaStore((s) => s.setAllCollapsed);
	const resetLayout = useResourceQuotaStore((s) => s.resetLayout);

	const {
		resources,
		isLoading,
		collectorAvailable,
		backgroundCollectorActive,
		error,
		isRefreshingAll,
		isRefreshingAny,
		refreshingSource,
		refreshAll,
		refreshOne,
	} = useResourceQuotaData(15_000);

	const updatedLabel = formatUpdatedAgo(resources);
	const allIds = resources.map((r) => r.resource);
	const allCollapsed =
		allIds.length > 0 && allIds.every((id) => collapsedIds.includes(id));

	return (
		<div className="flex h-full w-full flex-1 flex-col overflow-hidden">
			<PageHeader
				start={
					<div className="flex items-center gap-2">
						<Gauge className="size-4 text-muted-foreground" />
						<span className="font-medium text-foreground text-sm">
							资源额度看板
						</span>
						{updatedLabel && (
							<span className="text-muted-foreground text-xs">
								· 更新于 {updatedLabel}
							</span>
						)}
						{backgroundCollectorActive && (
							<span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-700 dark:text-emerald-400">
								后台 30s 自动采集
							</span>
						)}
					</div>
				}
				end={
					<div className="flex items-center gap-1.5">
						<Popover open={configOpen} onOpenChange={setConfigOpen}>
							<PopoverTrigger asChild>
								<button
									type="button"
									className="flex items-center gap-1 rounded-md border border-border/60 px-2 py-1 text-muted-foreground text-xs transition-colors hover:bg-fill-hover hover:text-foreground"
								>
									<SlidersHorizontal className="size-3" />
									<span>顶栏展示配置</span>
								</button>
							</PopoverTrigger>
							<PopoverContent
								align="end"
								sideOffset={6}
								className="max-h-[75vh] w-[440px] overflow-y-auto p-3"
							>
								<TitleBarConfigPanel
									resources={resources}
									onDone={() => setConfigOpen(false)}
								/>
							</PopoverContent>
						</Popover>
						<button
							type="button"
							onClick={toggleShowUsed}
							className="rounded-md border border-border/60 px-2 py-1 text-muted-foreground text-xs transition-colors hover:bg-fill-hover hover:text-foreground"
						>
							{showUsed ? "显示：已用 %" : "显示：剩余 %"}
						</button>
						<button
							type="button"
							onClick={() => setAllCollapsed(allIds, !allCollapsed)}
							className="flex items-center gap-1 rounded-md border border-border/60 px-2 py-1 text-muted-foreground text-xs transition-colors hover:bg-fill-hover hover:text-foreground"
						>
							{allCollapsed ? (
								<ChevronsUpDown className="size-3.5" />
							) : (
								<ChevronsDownUp className="size-3.5" />
							)}
							<span>{allCollapsed ? "全部展开" : "全部折叠"}</span>
						</button>
						<button
							type="button"
							onClick={resetLayout}
							title="恢复默认排序、折叠与顶栏置顶"
							className="flex items-center gap-1 rounded-md border border-border/60 px-2 py-1 text-muted-foreground text-xs transition-colors hover:bg-fill-hover hover:text-foreground"
						>
							<RotateCcw className="size-3" />
							<span>重置布局</span>
						</button>
						<button
							type="button"
							disabled={isRefreshingAny || !collectorAvailable}
							onClick={refreshAll}
							className="flex items-center gap-1.5 rounded-md bg-foreground px-2.5 py-1 font-medium text-background text-xs transition-opacity hover:opacity-90 disabled:opacity-50"
						>
							<SpinningIcon
								icon={RefreshCw}
								className={cn("size-3.5", isRefreshingAll && "animate-spin")}
							/>
							<span>{isRefreshingAll ? "刷新中..." : "刷新全部"}</span>
						</button>
					</div>
				}
			/>

			<div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
				{error && resources.length > 0 && (
					<p className="mb-3 rounded-md border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-amber-700 dark:text-amber-400 text-xs">
						{error}
					</p>
				)}
				{isLoading && resources.length === 0 ? (
					<p className="py-12 text-center text-muted-foreground text-sm">
						正在读取本机额度缓存...
					</p>
				) : resources.length === 0 ? (
					<p className="py-12 text-center text-muted-foreground text-sm">
						{error ?? "未找到额度缓存数据"}
					</p>
				) : (
					<SortableResourceList
						resources={resources}
						layout="grid"
						refreshingSource={refreshingSource}
						isRefreshingAll={isRefreshingAll}
						collectorAvailable={collectorAvailable}
						onRefreshOne={refreshOne}
					/>
				)}
			</div>
		</div>
	);
}
