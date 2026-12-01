import { cn } from "@superset/ui/utils";
import type { QuotaResource } from "lib/trpc/routers/resource-quota";
import { ArrowDown, ArrowUp, Check, RotateCcw } from "lucide-react";
import { useResourceQuotaStore } from "renderer/stores/resource-quota";
import {
	canonicalWindowKey,
	compactWindowLabel,
	displayPct,
	formatPct,
	getResourceBrand,
	hasSingleAccountDotPrefix,
	isWindowPinnedInList,
} from "./utils";

interface TitleBarConfigPanelProps {
	resources: QuotaResource[];
	onDone: () => void;
}

export function TitleBarConfigPanel({
	resources,
	onDone,
}: TitleBarConfigPanelProps) {
	const pinnedIds = useResourceQuotaStore((s) => s.pinnedIds);
	const pinnedWindows = useResourceQuotaStore((s) => s.pinnedWindows);
	const showUsed = useResourceQuotaStore((s) => s.showUsed);
	const togglePinned = useResourceQuotaStore((s) => s.togglePinned);
	const movePinned = useResourceQuotaStore((s) => s.movePinned);
	const togglePinnedWindow = useResourceQuotaStore((s) => s.togglePinnedWindow);
	const clearPinnedWindows = useResourceQuotaStore((s) => s.clearPinnedWindows);
	const resetTitleBarConfig = useResourceQuotaStore(
		(s) => s.resetTitleBarConfig,
	);

	const byId = new Map(resources.map((r) => [r.resource, r]));
	const orderedResources = [
		...pinnedIds
			.map((id) => byId.get(id))
			.filter((r): r is QuotaResource => r != null),
		...resources.filter((r) => !pinnedIds.includes(r.resource)),
	];

	return (
		<div className="space-y-2.5">
			<div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
				<span>勾选要常驻顶栏的平台与具体额度窗口（可多选分开展示）</span>
				<div className="flex shrink-0 items-center gap-1">
					<button
						type="button"
						onClick={resetTitleBarConfig}
						title="恢复默认顶栏配置"
						className="flex items-center gap-0.5 rounded border border-border/60 px-1.5 py-0.5 text-[10px] hover:bg-fill-hover hover:text-foreground"
					>
						<RotateCcw className="size-2.5" />
						<span>重置</span>
					</button>
					<button
						type="button"
						onClick={onDone}
						className="rounded bg-foreground px-2 py-0.5 font-medium text-[10px] text-background hover:opacity-90"
					>
						完成
					</button>
				</div>
			</div>

			<div className="space-y-1.5">
				{orderedResources.map((r) => {
					const brand = getResourceBrand(r);
					const pinnedIdx = pinnedIds.indexOf(r.resource);
					const isPinned = pinnedIdx !== -1;
					const selectedWins = pinnedWindows[r.resource] ?? [];
					const matchedCount = r.windows.filter((w) =>
						isWindowPinnedInList(r.resource, w, selectedWins),
					).length;
					const isAuto = isPinned && matchedCount === 0;
					const omitPrefix =
						r.resource === "claude_code" &&
						hasSingleAccountDotPrefix(r.windows);

					return (
						<div
							key={r.resource}
							className={cn(
								"rounded-lg border p-2",
								isPinned
									? "border-border bg-background/80"
									: "border-border/40 bg-background/30 opacity-75",
							)}
						>
							<div className="flex items-center justify-between gap-2">
								<button
									type="button"
									onClick={() => togglePinned(r.resource)}
									className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
								>
									<span
										className={cn(
											"flex size-4 shrink-0 items-center justify-center rounded border",
											isPinned
												? "border-foreground bg-foreground text-background"
												: "border-border",
										)}
									>
										{isPinned && <Check className="size-2.5" strokeWidth={3} />}
									</span>
									<span
										className="size-2 shrink-0 rounded-full"
										style={{ backgroundColor: brand.accent }}
									/>
									<span className="truncate font-medium text-foreground text-xs">
										{r.name}
									</span>
									{isPinned && (
										<span className="text-[10px] text-muted-foreground">
											{isAuto
												? "· 自动（最低窗口）"
												: `· 已选 ${matchedCount} 项`}
										</span>
									)}
								</button>

								{isPinned && (
									<div className="flex shrink-0 items-center gap-0.5">
										<button
											type="button"
											disabled={pinnedIdx <= 0}
											onClick={() => movePinned(r.resource, -1)}
											title="前移"
											className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-fill-hover hover:text-foreground disabled:opacity-30"
										>
											<ArrowUp className="size-3" />
										</button>
										<button
											type="button"
											disabled={pinnedIdx >= pinnedIds.length - 1}
											onClick={() => movePinned(r.resource, 1)}
											title="后移"
											className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-fill-hover hover:text-foreground disabled:opacity-30"
										>
											<ArrowDown className="size-3" />
										</button>
									</div>
								)}
							</div>

							{isPinned && r.windows.length > 0 && (
								<div className="mt-2 flex flex-wrap gap-1">
									<button
										type="button"
										onClick={() => clearPinnedWindows(r.resource)}
										className={cn(
											"rounded border px-1.5 py-0.5 text-[10px] transition-colors",
											isAuto
												? "border-foreground/50 bg-foreground/10 text-foreground"
												: "border-border/60 text-muted-foreground hover:bg-fill-hover hover:text-foreground",
										)}
									>
										自动(最低)
									</button>
									{r.windows.map((w) => {
										const checked = isWindowPinnedInList(
											r.resource,
											w,
											selectedWins,
										);
										const pct = formatPct(displayPct(w.remainingPct, showUsed));
										return (
											<button
												key={w.id}
												type="button"
												onClick={() =>
													togglePinnedWindow(
														r.resource,
														canonicalWindowKey(r.resource, w),
														r.windows.map((item) =>
															canonicalWindowKey(r.resource, item),
														),
													)
												}
												title={w.label}
												className={cn(
													"inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] transition-colors",
													checked
														? "border-foreground/60 bg-foreground text-background"
														: "border-border/60 text-muted-foreground hover:bg-fill-hover hover:text-foreground",
												)}
											>
												<span className="truncate">
													{compactWindowLabel(w.label, r.resource, omitPrefix)}
												</span>
												<span className="shrink-0 font-mono opacity-80">
													{pct}
												</span>
											</button>
										);
									})}
								</div>
							)}
						</div>
					);
				})}
			</div>
		</div>
	);
}
