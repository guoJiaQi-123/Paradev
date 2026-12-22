import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { Popover, PopoverContent, PopoverTrigger } from "@superset/ui/popover";
import { cn } from "@superset/ui/utils";
import { useNavigate } from "@tanstack/react-router";
import { Gauge, Maximize2, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import { SortableResourceList } from "renderer/components/ResourceQuota/SortableResourceBoard";
import { TitleBarConfigPanel } from "renderer/components/ResourceQuota/TitleBarConfigPanel";
import { useResourceQuotaData } from "renderer/components/ResourceQuota/useResourceQuotaData";
import {
	displayPct,
	formatPct,
	formatUpdatedAgo,
	getResourceBrand,
	resolveTitleBarPills,
} from "renderer/components/ResourceQuota/utils";
import { useResourceQuotaStore } from "renderer/stores/resource-quota";

export function QuotaTitleBarPills() {
	const [open, setOpen] = useState(false);
	const [configuring, setConfiguring] = useState(false);
	const navigate = useNavigate();
	const pinnedIds = useResourceQuotaStore((s) => s.pinnedIds);
	const pinnedWindows = useResourceQuotaStore((s) => s.pinnedWindows);
	const showUsed = useResourceQuotaStore((s) => s.showUsed);
	const toggleShowUsed = useResourceQuotaStore((s) => s.toggleShowUsed);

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

	const pills = useMemo(
		() => resolveTitleBarPills(resources, pinnedIds, pinnedWindows),
		[resources, pinnedIds, pinnedWindows],
	);

	if (pills.length === 0 && !open && resources.length === 0) return null;

	const updatedLabel = formatUpdatedAgo(resources);

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) setConfiguring(false);
			}}
		>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label="资源额度"
					title="点击展开资源额度详情与顶栏展示配置"
					className="no-drag hide-scrollbar flex h-7 max-w-[46vw] items-center gap-1 overflow-x-auto rounded-md px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground data-[state=open]:bg-fill-hover data-[state=open]:text-foreground"
				>
					{pills.length === 0 ? (
						<span className="inline-flex items-center gap-1 rounded border border-border/60 bg-background/60 px-1.5 py-0.5 text-[10px] text-muted-foreground">
							<Gauge className="size-3" />
							<span>额度</span>
						</span>
					) : (
						pills.map((pill) => {
							const brand = getResourceBrand(pill.resource);
							const numericRem = pill.segments
								.map((s) => s.window?.remainingPct)
								.filter((v): v is number => typeof v === "number");
							const minRem =
								numericRem.length > 0 ? Math.min(...numericRem) : null;
							const pillDanger = minRem !== null && minRem <= 10;
							const pillWarn = minRem !== null && minRem <= 30;
							return (
								<span
									key={pill.key}
									title={pill.tooltip}
									className={cn(
										"inline-flex shrink-0 items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px]",
										pillDanger
											? "border-red-500/35 bg-red-500/15 text-foreground/90"
											: pillWarn
												? "border-amber-500/35 bg-amber-500/15 text-foreground/90"
												: "border-border/60 bg-background/60 text-foreground/90",
									)}
								>
									<span className="inline-flex shrink-0 items-center gap-1">
										<span
											className="size-1.5 shrink-0 rounded-full"
											style={{ backgroundColor: brand.accent }}
										/>
										<span className="whitespace-nowrap font-sans font-medium">
											{pill.header}
										</span>
									</span>
									{pill.segments.map((seg, idx) => {
										const rem = seg.window?.remainingPct ?? null;
										const pct = displayPct(rem, showUsed);
										const segDanger = rem !== null && rem <= 10;
										const segWarn = rem !== null && rem <= 30;
										return (
											<span
												key={seg.key}
												title={seg.tooltip}
												className={cn(
													"inline-flex shrink-0 items-center gap-1 whitespace-nowrap",
													idx > 0 && "border-border/60 border-l pl-1.5",
													segDanger
														? "text-red-700 dark:text-red-400"
														: segWarn
															? "text-amber-700 dark:text-amber-400"
															: "text-foreground/90",
												)}
											>
												{seg.label && (
													<span className="font-sans text-muted-foreground">
														{seg.label}
													</span>
												)}
												<span>{formatPct(pct)}</span>
											</span>
										);
									})}
								</span>
							);
						})
					)}
				</button>
			</PopoverTrigger>
			<PopoverContent align="start" sideOffset={6} className="w-[460px] p-0">
				<div className="flex items-center justify-between gap-2 border-border border-b px-3 py-2">
					<div className="flex min-w-0 items-center gap-1.5">
						<Gauge className="size-3.5 shrink-0 text-muted-foreground" />
						<span className="font-medium text-foreground text-xs">
							{configuring ? "配置顶栏展示" : "资源额度"}
						</span>
						{!configuring && updatedLabel && (
							<span className="truncate text-[11px] text-muted-foreground">
								· {updatedLabel}
							</span>
						)}
					</div>
					<div className="flex shrink-0 items-center gap-1">
						<button
							type="button"
							onClick={() => setConfiguring((v) => !v)}
							title="自定义顶栏展示哪些平台与具体额度窗口"
							className={cn(
								"flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] transition-colors",
								configuring
									? "border-foreground/60 bg-foreground text-background"
									: "border-border/60 text-muted-foreground hover:bg-fill-hover hover:text-foreground",
							)}
						>
							<SlidersHorizontal className="size-2.5" />
							<span>顶栏配置</span>
						</button>
						<button
							type="button"
							onClick={toggleShowUsed}
							className="rounded border border-border/60 px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-fill-hover hover:text-foreground"
						>
							{showUsed ? "已用%" : "剩余%"}
						</button>
						<button
							type="button"
							aria-label="在全屏多列看板打开"
							onClick={() => {
								setOpen(false);
								setConfiguring(false);
								void navigate({ to: "/quota" });
							}}
							title="在全屏多列看板打开"
							className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-fill-hover hover:text-foreground"
						>
							<Maximize2 className="size-3" />
						</button>
						<button
							type="button"
							disabled={isRefreshingAny || !collectorAvailable}
							onClick={refreshAll}
							className="flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-fill-hover hover:text-foreground disabled:opacity-50"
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
					{configuring ? (
						<TitleBarConfigPanel
							resources={resources}
							onDone={() => setConfiguring(false)}
						/>
					) : isLoading && resources.length === 0 ? (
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
