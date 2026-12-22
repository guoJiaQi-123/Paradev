import {
	closestCenter,
	DndContext,
	type DragEndEvent,
	PointerSensor,
	useSensor,
	useSensors,
} from "@dnd-kit/core";
import {
	arrayMove,
	rectSortingStrategy,
	SortableContext,
	useSortable,
	verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { cn } from "@superset/ui/utils";
import type { QuotaResource } from "lib/trpc/routers/resource-quota";
import {
	AlertTriangle,
	ChevronDown,
	ChevronRight,
	GripVertical,
	Pin,
	RefreshCw,
} from "lucide-react";
import { useMemo } from "react";
import { useResourceQuotaStore } from "renderer/stores/resource-quota";
import {
	barColorClass,
	canonicalWindowKey,
	displayPct,
	formatPct,
	formatResetCountdown,
	getResourceBrand,
	isWindowPinnedInList,
	parseMasoPills,
	pillColorClass,
	primaryWindow,
	sortResourcesByOrder,
	statusToTone,
} from "./utils";

const EMPTY_STRING_ARRAY: readonly string[] = [];

interface SortableResourceCardProps {
	item: QuotaResource;
	isRefreshing: boolean;
	collectorAvailable: boolean;
	onRefreshOne: (source: string) => void;
}

export function SortableResourceCard({
	item,
	isRefreshing,
	collectorAvailable,
	onRefreshOne,
}: SortableResourceCardProps) {
	const showUsed = useResourceQuotaStore((s) => s.showUsed);
	const isCollapsed = useResourceQuotaStore((s) =>
		s.collapsedIds.includes(item.resource),
	);
	const modelsExpanded = useResourceQuotaStore((s) =>
		s.expandedModelIds.includes(item.resource),
	);
	const isPinned = useResourceQuotaStore((s) =>
		s.pinnedIds.includes(item.resource),
	);
	const pinnedWindowIds = useResourceQuotaStore(
		(s) => s.pinnedWindows[item.resource] ?? EMPTY_STRING_ARRAY,
	);
	const toggleCollapsed = useResourceQuotaStore((s) => s.toggleCollapsed);
	const toggleModelsExpanded = useResourceQuotaStore(
		(s) => s.toggleModelsExpanded,
	);
	const togglePinned = useResourceQuotaStore((s) => s.togglePinned);
	const togglePinnedWindow = useResourceQuotaStore((s) => s.togglePinnedWindow);

	const {
		attributes,
		listeners,
		setNodeRef,
		setActivatorNodeRef,
		transform,
		transition,
		isDragging,
	} = useSortable({ id: item.resource });

	const brand = getResourceBrand(item);
	const isUnavailable = item.status !== "ok";
	const hasModels = item.models.length > 0;
	const summaryWindow = primaryWindow(item);

	return (
		<div
			ref={setNodeRef}
			style={{
				transform: CSS.Translate.toString(transform),
				transition,
			}}
			className={cn(
				"group relative rounded-lg border border-border/60 bg-background/70 p-2.5 transition-shadow",
				isDragging && "z-20 opacity-85 shadow-lg ring-1 ring-ring",
			)}
		>
			<div className="flex items-center justify-between gap-1.5">
				<div className="flex min-w-0 items-center gap-1.5">
					<button
						type="button"
						ref={setActivatorNodeRef}
						{...attributes}
						{...listeners}
						title="拖拽调整顺序"
						className="-ml-1 flex size-5 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground/50 hover:bg-fill-hover hover:text-foreground active:cursor-grabbing"
					>
						<GripVertical className="size-3" />
					</button>
					<span
						className="flex size-5 shrink-0 items-center justify-center rounded font-semibold text-[10px] text-white"
						style={{ backgroundColor: brand.accent }}
					>
						{brand.shortLabel}
					</span>
					<button
						type="button"
						onClick={() => toggleCollapsed(item.resource)}
						className="flex min-w-0 items-center gap-1 text-left"
						title={isCollapsed ? "展开卡片" : "折叠卡片"}
					>
						<span className="truncate font-medium text-foreground text-xs">
							{item.name}
						</span>
						{isCollapsed ? (
							<ChevronRight className="size-3 shrink-0 text-muted-foreground" />
						) : (
							<ChevronDown className="size-3 shrink-0 text-muted-foreground/60" />
						)}
					</button>
					{item.stale && (
						<span
							title="缓存已过期，等待重新采集"
							className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1 py-0.5 text-[10px] text-amber-700 dark:text-amber-400"
						>
							<AlertTriangle className="size-2.5" />
							<span>过期</span>
						</span>
					)}
					{isUnavailable && !item.stale && (
						<span className="size-1.5 shrink-0 rounded-full bg-amber-500" />
					)}
				</div>

				<div className="flex shrink-0 items-center gap-0.5">
					{isCollapsed && summaryWindow && (
						<span className="mr-1 font-mono text-[11px] text-muted-foreground">
							{showUsed ? "已用 " : "剩 "}
							<strong className="text-foreground">
								{formatPct(displayPct(summaryWindow.remainingPct, showUsed))}
							</strong>
						</span>
					)}
					{!isCollapsed && hasModels && (
						<button
							type="button"
							onClick={() => toggleModelsExpanded(item.resource)}
							className="flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-fill-hover hover:text-foreground"
						>
							{modelsExpanded ? (
								<ChevronDown className="size-3" />
							) : (
								<ChevronRight className="size-3" />
							)}
							<span>{item.models.length}</span>
						</button>
					)}
					<button
						type="button"
						onClick={() => togglePinned(item.resource)}
						title={isPinned ? "从顶栏取消置顶" : "置顶到顶栏摘要"}
						className={cn(
							"flex size-5 items-center justify-center rounded transition-colors hover:bg-fill-hover",
							isPinned
								? "text-foreground"
								: "text-muted-foreground/50 opacity-0 group-hover:opacity-100",
						)}
					>
						<Pin className={cn("size-3", isPinned && "fill-current")} />
					</button>
					<button
						type="button"
						disabled={isRefreshing || !collectorAvailable}
						onClick={() => onRefreshOne(item.resource)}
						title={`单独刷新 ${item.name}`}
						className="flex size-5 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-fill-hover hover:text-foreground disabled:opacity-40"
					>
						<SpinningIcon
							icon={RefreshCw}
							className={cn("size-3", isRefreshing && "animate-spin")}
						/>
					</button>
				</div>
			</div>

			{!isCollapsed && (
				<>
					{item.problem && (
						<p className="mt-1.5 truncate text-[11px] text-amber-700 dark:text-amber-400">
							{item.problem}
						</p>
					)}

					{item.windows.length > 0 && (
						<div className="mt-2 space-y-1.5">
							{item.windows.map((w) => {
								const shown = displayPct(w.remainingPct, showUsed);
								const reset = formatResetCountdown(w.resetsAt);
								const isWinPinned =
									isPinned &&
									isWindowPinnedInList(item.resource, w, pinnedWindowIds);
								return (
									<div key={w.id} className="group/win space-y-0.5">
										<div className="flex items-center justify-between gap-1.5 text-[11px]">
											<span className="min-w-0 truncate text-muted-foreground">
												{w.label}
											</span>
											<div className="flex shrink-0 items-center gap-1">
												<span className="font-mono text-[11px] text-foreground">
													{formatPct(shown)}
													{reset ? (
														<span className="ml-1 text-[10px] text-muted-foreground">
															· {reset}
														</span>
													) : null}
												</span>
												<button
													type="button"
													onClick={() =>
														togglePinnedWindow(
															item.resource,
															canonicalWindowKey(item.resource, w),
															item.windows.map((win) =>
																canonicalWindowKey(item.resource, win),
															),
														)
													}
													title={
														isWinPinned
															? "从顶栏移除该额度窗口"
															: "置顶该额度窗口到顶栏"
													}
													className={cn(
														"flex size-4 items-center justify-center rounded transition-colors hover:bg-fill-hover",
														isWinPinned
															? "text-foreground"
															: "text-muted-foreground/50 opacity-0 group-hover/win:opacity-100",
													)}
												>
													<Pin
														className={cn(
															"size-2.5",
															isWinPinned && "fill-current",
														)}
													/>
												</button>
											</div>
										</div>
										<div className="h-1 w-full overflow-hidden rounded-full bg-muted/70">
											<div
												className={cn(
													"h-full rounded-full transition-all",
													barColorClass(w.remainingPct),
												)}
												style={{ width: `${shown ?? 0}%` }}
											/>
										</div>
									</div>
								);
							})}
						</div>
					)}

					{item.balances.length > 0 && (
						<div className="mt-1.5 flex flex-wrap gap-1.5">
							{item.balances.map((b) => (
								<span
									key={b.label}
									className="rounded border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground"
								>
									{b.label}:{" "}
									<strong className="text-foreground">{b.value}</strong>
								</span>
							))}
						</div>
					)}

					{hasModels && modelsExpanded && (
						<div className="mt-2 space-y-1 border-border/50 border-t pt-2">
							{item.models.map((m) => {
								const maso =
									item.resource === "maso" ? parseMasoPills(m.text) : null;
								return (
									<div
										key={m.id}
										className="flex items-center justify-between gap-1.5 text-[11px]"
									>
										<span className="min-w-0 truncate font-mono text-[11px] text-foreground/90">
											{m.id}
										</span>
										{maso ? (
											<div className="flex shrink-0 items-center gap-1">
												<span
													className={cn(
														"rounded border px-1 py-0.5 font-mono text-[10px]",
														pillColorClass(maso.slaTone),
													)}
												>
													{maso.slaText}
												</span>
												{maso.ttftText && (
													<span
														className={cn(
															"rounded border px-1 py-0.5 font-mono text-[10px]",
															pillColorClass(maso.ttftTone),
														)}
													>
														{maso.ttftText}
													</span>
												)}
												{maso.tpsText && (
													<span
														className={cn(
															"rounded border px-1 py-0.5 font-mono text-[10px]",
															pillColorClass(maso.tpsTone),
														)}
													>
														{maso.tpsText}
													</span>
												)}
											</div>
										) : (
											<span
												className={cn(
													"shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px]",
													pillColorClass(statusToTone(m.status)),
												)}
											>
												{m.text.replace(/^[🟢🟡🔴🔵]\s*/u, "")}
											</span>
										)}
									</div>
								);
							})}
						</div>
					)}
				</>
			)}
		</div>
	);
}

interface SortableResourceListProps {
	resources: QuotaResource[];
	layout: "list" | "grid";
	refreshingSource: string | null;
	isRefreshingAll: boolean;
	collectorAvailable: boolean;
	onRefreshOne: (source: string) => void;
}

export function SortableResourceList({
	resources,
	layout,
	refreshingSource,
	isRefreshingAll,
	collectorAvailable,
	onRefreshOne,
}: SortableResourceListProps) {
	const order = useResourceQuotaStore((s) => s.order);
	const setOrder = useResourceQuotaStore((s) => s.setOrder);

	const activeRefreshKeys = useResourceQuotaStore((s) => s.activeRefreshKeys);

	const orderedResources = useMemo(
		() => sortResourcesByOrder(resources, order),
		[resources, order],
	);
	const ids = useMemo(
		() => orderedResources.map((r) => r.resource),
		[orderedResources],
	);

	const sensors = useSensors(
		useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
	);

	const handleDragEnd = (event: DragEndEvent) => {
		const { active, over } = event;
		if (!over || active.id === over.id) return;
		const oldIndex = ids.indexOf(String(active.id));
		const newIndex = ids.indexOf(String(over.id));
		if (oldIndex === -1 || newIndex === -1) return;
		const reorderedVisible = arrayMove(ids, oldIndex, newIndex);
		const absentSaved = order.filter((id) => !ids.includes(id));
		setOrder([...reorderedVisible, ...absentSaved]);
	};

	return (
		<DndContext
			sensors={sensors}
			collisionDetection={closestCenter}
			onDragEnd={handleDragEnd}
		>
			<SortableContext
				items={ids}
				strategy={
					layout === "grid" ? rectSortingStrategy : verticalListSortingStrategy
				}
			>
				<div
					className={cn(
						layout === "grid"
							? "grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-3"
							: "space-y-2",
					)}
				>
					{orderedResources.map((item) => (
						<SortableResourceCard
							key={item.resource}
							item={item}
							isRefreshing={
								isRefreshingAll ||
								refreshingSource === item.resource ||
								activeRefreshKeys.includes(item.resource)
							}
							collectorAvailable={collectorAvailable}
							onRefreshOne={onRefreshOne}
						/>
					))}
				</div>
			</SortableContext>
		</DndContext>
	);
}
