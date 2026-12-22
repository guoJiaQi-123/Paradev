import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { Popover, PopoverContent, PopoverTrigger } from "@superset/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@superset/ui/tooltip";
import { cn } from "@superset/ui/utils";
import { useNavigate } from "@tanstack/react-router";
import {
	ChevronsDownUp,
	ChevronsUpDown,
	Gauge,
	Maximize2,
	RefreshCw,
} from "lucide-react";
import { useState } from "react";
import { SortableResourceList } from "renderer/components/ResourceQuota/SortableResourceBoard";
import { useResourceQuotaData } from "renderer/components/ResourceQuota/useResourceQuotaData";
import {
	formatUpdatedAgo,
	parseMasoPills,
} from "renderer/components/ResourceQuota/utils";
import {
	RAIL_ICON_CLASS,
	RAIL_ICON_STROKE_WIDTH,
	railButtonClass,
} from "renderer/routes/_authenticated/_dashboard/components/RailButton";
import { useResourceQuotaStore } from "renderer/stores/resource-quota";

export function ResourceQuotaRailButton() {
	const [open, setOpen] = useState(false);
	const navigate = useNavigate();
	const showUsed = useResourceQuotaStore((s) => s.showUsed);
	const collapsedIds = useResourceQuotaStore((s) => s.collapsedIds);
	const toggleShowUsed = useResourceQuotaStore((s) => s.toggleShowUsed);
	const setAllCollapsed = useResourceQuotaStore((s) => s.setAllCollapsed);

	const {
		resources,
		isLoading,
		collectorAvailable,
		error,
		isRefreshingAll,
		isRefreshingAny,
		refreshingSource,
		refreshAll,
		refreshOne,
	} = useResourceQuotaData(open ? 15_000 : 30_000);

	const hasAlert = resources.some(
		(r) =>
			r.windows.some(
				(w) => typeof w.remainingPct === "number" && w.remainingPct <= 10,
			) ||
			r.models.some((m) => {
				if (r.resource === "maso") {
					const pills = parseMasoPills(m.text);
					if (pills) {
						return (
							pills.slaTone === "danger" ||
							pills.ttftTone === "danger" ||
							pills.tpsTone === "danger"
						);
					}
				}
				return m.status === 3;
			}),
	);
	const updatedLabel = formatUpdatedAgo(resources);
	const allIds = resources.map((r) => r.resource);
	const allCollapsed =
		allIds.length > 0 && allIds.every((id) => collapsedIds.includes(id));

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<Tooltip delayDuration={300}>
				<TooltipTrigger asChild>
					<PopoverTrigger asChild>
						<button
							type="button"
							aria-label="资源额度"
							className={railButtonClass(open)}
						>
							<Gauge
								className={RAIL_ICON_CLASS}
								strokeWidth={RAIL_ICON_STROKE_WIDTH}
							/>
							{hasAlert && (
								<span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-amber-500" />
							)}
						</button>
					</PopoverTrigger>
				</TooltipTrigger>
				<TooltipContent side="right">资源额度</TooltipContent>
			</Tooltip>

			<PopoverContent
				side="right"
				align="end"
				sideOffset={8}
				className="w-[440px] p-0"
			>
				<div className="flex items-center justify-between gap-2 border-border border-b px-3 py-2">
					<div className="flex min-w-0 items-center gap-1.5">
						<Gauge className="size-3.5 shrink-0 text-muted-foreground" />
						<span className="font-medium text-foreground text-xs">
							资源额度
						</span>
						{updatedLabel && (
							<span className="truncate text-[11px] text-muted-foreground">
								· {updatedLabel}
							</span>
						)}
					</div>
					<div className="flex shrink-0 items-center gap-1">
						<button
							type="button"
							onClick={toggleShowUsed}
							title="切换显示剩余百分比或已用百分比"
							className="rounded border border-border/60 px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
						>
							{showUsed ? "已用%" : "剩余%"}
						</button>
						<button
							type="button"
							aria-label={allCollapsed ? "全部展开" : "全部折叠"}
							onClick={() => setAllCollapsed(allIds, !allCollapsed)}
							title={allCollapsed ? "全部展开" : "全部折叠"}
							className="flex size-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
						>
							{allCollapsed ? (
								<ChevronsUpDown className="size-3.5" />
							) : (
								<ChevronsDownUp className="size-3.5" />
							)}
						</button>
						<button
							type="button"
							aria-label="在全屏多列看板打开"
							onClick={() => {
								setOpen(false);
								void navigate({ to: "/quota" });
							}}
							title="在全屏多列看板打开"
							className="flex size-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
						>
							<Maximize2 className="size-3" />
						</button>
						<button
							type="button"
							disabled={isRefreshingAny || !collectorAvailable}
							onClick={refreshAll}
							title="刷新全部平台"
							className="flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground disabled:opacity-50"
						>
							<SpinningIcon
								icon={RefreshCw}
								className={cn("size-3", isRefreshingAll && "animate-spin")}
							/>
							<span>{isRefreshingAll ? "刷新中" : "刷新"}</span>
						</button>
					</div>
				</div>

				<div className="max-h-[72vh] overflow-y-auto p-2.5">
					{error && resources.length > 0 && (
						<p className="mb-2 rounded-md bg-amber-500/10 px-2.5 py-1.5 text-amber-700 dark:text-amber-400 text-xs">
							{error}
						</p>
					)}
					{isLoading && resources.length === 0 ? (
						<p className="py-6 text-center text-muted-foreground text-xs">
							正在读取本机额度缓存...
						</p>
					) : resources.length === 0 ? (
						<p className="py-6 text-center text-muted-foreground text-xs">
							{error ?? "未找到额度缓存数据"}
						</p>
					) : (
						<SortableResourceList
							resources={resources}
							layout="list"
							refreshingSource={refreshingSource}
							isRefreshingAll={isRefreshingAll}
							collectorAvailable={collectorAvailable}
							onRefreshOne={refreshOne}
						/>
					)}
				</div>
			</PopoverContent>
		</Popover>
	);
}
