import { cn } from "@superset/ui/utils";
import {
	ArrowRight,
	CheckCircle2,
	ChevronDown,
	Circle,
	Clock,
	Link2,
	Play,
	Plus,
	Sparkles,
	Trash2,
} from "lucide-react";
import { useState } from "react";
import { EditableSubtaskTitle } from "./EditableSubtaskTitle";
import { useToday } from "./hooks/useToday";
import {
	type DailySummary,
	type DayPlanRecord,
	getItemWorkspaces,
	makeId,
	nextStatus,
	type PlanItem,
	type PlanPriority,
	PRIORITY_META,
	subtaskProgress,
	type WeekPlanRecord,
} from "./types";

interface WeekBoardViewProps {
	weekPlan: WeekPlanRecord;
	dailySummaries: DailySummary[];
	onPersistWeek: (next: WeekPlanRecord, immediate?: boolean) => void;
	onPersistDayRecord: (next: DayPlanRecord) => void;
	onCarryToNextDay: (fromDate: string, item: PlanItem) => void;
	onOpenDay: (date: string) => void;
	onOpenWorkspace: (workspaceId: string) => void;
	resolveWorkspaceName: (workspaceId: string, fallback: string) => string;
	workspaceActivityById: ReadonlyMap<string, "working" | "permission" | "idle">;
	onLaunchNewWorkspaceForDayItem: (date: string, item: PlanItem) => void;
	onGenerateWeekReview: () => void;
	renderGoalList: (
		items: PlanItem[],
		onChange: (updater: (prev: PlanItem[]) => PlanItem[]) => void,
	) => React.ReactNode;
}

export function WeekBoardView({
	weekPlan,
	dailySummaries,
	onPersistWeek,
	onPersistDayRecord,
	onCarryToNextDay,
	onOpenDay,
	onOpenWorkspace,
	resolveWorkspaceName,
	workspaceActivityById,
	onLaunchNewWorkspaceForDayItem,
	onGenerateWeekReview,
	renderGoalList,
}: WeekBoardViewProps) {
	const today = useToday();
	const [topPanelOpen, setTopPanelOpen] = useState(true);
	const [draftByDate, setDraftByDate] = useState<Record<string, string>>({});
	const [priorityByDate, setPriorityByDate] = useState<
		Record<string, PlanPriority>
	>({});
	const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
	const [subDraftByCard, setSubDraftByCard] = useState<Record<string, string>>(
		{},
	);

	const handleQuickAddDayItem = (summary: DailySummary) => {
		const title = (draftByDate[summary.date] ?? "").trim();
		if (!title) return;
		const priority = priorityByDate[summary.date] ?? "P1";
		const item: PlanItem = {
			id: makeId("goal"),
			priority,
			title,
			status: "todo",
			source: "周看板",
		};
		onPersistDayRecord({
			...summary.record,
			items: [...summary.record.items, item],
		});
		setDraftByDate((prev) => ({ ...prev, [summary.date]: "" }));
	};

	const updateDayItem = (
		summary: DailySummary,
		itemId: string,
		updater: (item: PlanItem) => PlanItem | null,
	) => {
		const nextItems = summary.record.items.flatMap((it) => {
			if (it.id !== itemId) return [it];
			const updated = updater(it);
			return updated ? [updated] : [];
		});
		onPersistDayRecord({
			...summary.record,
			items: nextItems,
		});
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-hidden">
			{/* Collapsible Top Bar: Weekly Goals & Weekly Review */}
			<div className="shrink-0 border-b border-border/60 bg-muted/10">
				<div className="flex items-center justify-between px-5 py-2">
					<button
						type="button"
						onClick={() => setTopPanelOpen((v) => !v)}
						className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground/90 hover:text-foreground"
					>
						<ChevronDown
							className={cn(
								"size-3.5 transition-transform",
								!topPanelOpen && "-rotate-90",
							)}
						/>
						<span>本周核心目标 & 复盘</span>
						<span className="font-mono text-[11px] font-normal text-muted-foreground">
							({weekPlan.items.filter((i) => i.status === "done").length}/
							{weekPlan.items.filter((i) => i.status !== "dropped").length})
						</span>
					</button>
					<button
						type="button"
						onClick={onGenerateWeekReview}
						className="inline-flex items-center gap-1 rounded-md border border-border/60 px-2 py-1 text-[11px] text-foreground/90 transition-colors hover:bg-fill-hover"
					>
						<Sparkles className="size-3 text-amber-700 dark:text-amber-400" />
						<span>一键汇总本周复盘</span>
					</button>
				</div>

				{topPanelOpen && (
					<div className="grid max-h-[280px] grid-cols-1 gap-4 overflow-y-auto border-t border-border/40 px-5 py-3 lg:grid-cols-12">
						<div className="lg:col-span-7">
							{renderGoalList(weekPlan.items, (updater) =>
								onPersistWeek(
									{ ...weekPlan, items: updater(weekPlan.items) },
									true,
								),
							)}
						</div>
						<div className="flex flex-col gap-1.5 lg:col-span-5">
							<span className="text-[11px] font-medium text-muted-foreground">
								本周复盘笔记
							</span>
							<textarea
								value={weekPlan.reviewNote}
								onChange={(e) =>
									onPersistWeek({ ...weekPlan, reviewNote: e.target.value })
								}
								rows={6}
								placeholder="点击右上角「一键汇总本周复盘」，或直接记录本周核心产出与反思..."
								className="w-full flex-1 resize-y rounded-lg border border-border/60 bg-background/70 p-2.5 font-mono text-xs leading-relaxed text-foreground outline-none focus:border-ring"
							/>
						</div>
					</div>
				)}
			</div>

			{/* 7-Column Weekly Kanban Board */}
			<div className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden p-4">
				<div className="grid h-full min-w-[1160px] grid-cols-7 gap-2.5">
					{dailySummaries.map((day) => {
						const isToday = day.date === today;
						const pct =
							day.total > 0 ? Math.round((day.done / day.total) * 100) : 0;
						const draftVal = draftByDate[day.date] ?? "";
						const prioVal = priorityByDate[day.date] ?? "P1";

						return (
							<div
								key={day.date}
								className={cn(
									"flex min-h-0 flex-col rounded-xl border bg-muted/15",
									isToday
										? "border-emerald-500/50 bg-emerald-500/[0.03]"
										: "border-border/60",
								)}
							>
								{/* Column Header */}
								<div className="shrink-0 border-b border-border/50 px-2.5 py-2">
									<div className="flex items-center justify-between gap-1">
										<button
											type="button"
											onClick={() => onOpenDay(day.date)}
											className="flex items-center gap-1.5 text-left hover:underline"
										>
											<span className="text-xs font-semibold text-foreground">
												{day.weekday}
											</span>
											<span className="font-mono text-[11px] text-muted-foreground">
												{day.date.slice(5)}
											</span>
											{isToday && (
												<span className="rounded bg-emerald-500/20 px-1 py-0.25 text-[9px] font-medium text-emerald-700 dark:text-emerald-300">
													今天
												</span>
											)}
										</button>
										<span className="font-mono text-[10px] text-muted-foreground">
											{day.done}/{day.total}
										</span>
									</div>
									<div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-muted/70">
										<div
											className="h-full rounded-full bg-emerald-500 transition-all"
											style={{ width: `${pct}%` }}
										/>
									</div>
								</div>

								{/* Cards list */}
								<div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
									{day.items.length === 0 ? (
										<div className="py-4 text-center text-[11px] text-muted-foreground/50">
											暂无目标
										</div>
									) : (
										day.items.map((item) => {
											const meta = PRIORITY_META[item.priority];
											const subProg = subtaskProgress(item);
											const linkedList = getItemWorkspaces(item);
											const hasWorkingWs = linkedList.some(
												(w) => workspaceActivityById.get(w.id) === "working",
											);
											const hasPermissionWs = linkedList.some(
												(w) => workspaceActivityById.get(w.id) === "permission",
											);
											const isExpanded = expandedCardId === item.id;
											return (
												<div
													key={item.id}
													className={cn(
														"group rounded-lg border border-border/60 border-l-2 bg-background/80 p-2 transition-colors hover:border-border",
														meta.borderClass,
													)}
												>
													<div className="flex items-start gap-1.5">
														<button
															type="button"
															title="切换状态"
															onClick={() =>
																updateDayItem(day, item.id, (it) => ({
																	...it,
																	status: nextStatus(it.status),
																}))
															}
															className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground"
														>
															{item.status === "done" ? (
																<CheckCircle2 className="size-3.5 text-emerald-500" />
															) : item.status === "in_progress" ? (
																<Clock className="size-3.5 text-amber-700 dark:text-amber-400" />
															) : (
																<Circle className="size-3.5" />
															)}
														</button>
														<button
															type="button"
															onClick={() =>
																setExpandedCardId(isExpanded ? null : item.id)
															}
															className={cn(
																"min-w-0 flex-1 text-left text-xs leading-snug",
																item.status === "done"
																	? "text-muted-foreground line-through"
																	: "text-foreground/95",
															)}
														>
															{item.title}
														</button>
													</div>

													{/* Card footer chips */}
													<div className="mt-1.5 flex items-center justify-between gap-1 pl-5">
														<div className="flex flex-wrap items-center gap-1">
															<span
																className={cn(
																	"rounded px-1 py-0.2 font-mono text-[9px]",
																	meta.badgeClass,
																)}
															>
																{item.priority}
															</span>
															{subProg.total > 0 && (
																<button
																	type="button"
																	onClick={() =>
																		setExpandedCardId(
																			isExpanded ? null : item.id,
																		)
																	}
																	className="rounded bg-muted/70 px-1 py-0.2 font-mono text-[9px] text-muted-foreground hover:text-foreground"
																>
																	子目标 {subProg.done}/{subProg.total}
																</button>
															)}
															{linkedList.length > 0 && (
																<button
																	type="button"
																	title={linkedList
																		.map((w) =>
																			resolveWorkspaceName(w.id, w.name),
																		)
																		.join(" / ")}
																	onClick={() => {
																		if (linkedList.length === 1) {
																			onOpenWorkspace(linkedList[0].id);
																		} else {
																			setExpandedCardId(
																				isExpanded ? null : item.id,
																			);
																		}
																	}}
																	className={cn(
																		"inline-flex items-center gap-1 rounded px-1 py-0.2 font-mono text-[9px] transition-colors",
																		hasWorkingWs
																			? "bg-emerald-500/25 text-emerald-800 dark:text-emerald-200"
																			: hasPermissionWs
																				? "bg-amber-500/25 text-amber-800 dark:text-amber-200"
																				: "bg-sky-500/15 text-sky-700 dark:text-sky-300 hover:text-sky-800 dark:hover:text-sky-200",
																	)}
																>
																	{hasWorkingWs || hasPermissionWs ? (
																		<span className="relative flex size-1.5 shrink-0">
																			<span
																				className={cn(
																					"absolute inline-flex h-full w-full animate-ping rounded-full opacity-75",
																					hasWorkingWs
																						? "bg-emerald-400"
																						: "bg-amber-400",
																				)}
																			/>
																			<span
																				className={cn(
																					"relative inline-flex size-1.5 rounded-full",
																					hasWorkingWs
																						? "bg-emerald-400"
																						: "bg-amber-400",
																				)}
																			/>
																		</span>
																	) : (
																		<Link2 className="size-2.5" />
																	)}
																	{linkedList.length > 1 && (
																		<span>{linkedList.length}</span>
																	)}
																</button>
															)}
														</div>

														<div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
															<button
																type="button"
																title="明天继续（平移到下一天）"
																onClick={() => {
																	if (item.status === "todo") {
																		updateDayItem(day, item.id, (it) => ({
																			...it,
																			status: "in_progress",
																		}));
																	}
																	onCarryToNextDay(day.date, item);
																}}
																className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-fill-hover hover:text-amber-700 dark:hover:text-amber-300"
															>
																<ArrowRight className="size-3" />
															</button>
															<button
																type="button"
																title="新建工作区去执行（自动绑定此目标）"
																onClick={() =>
																	onLaunchNewWorkspaceForDayItem(day.date, item)
																}
																className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-fill-hover hover:text-foreground"
															>
																<Play className="size-2.5 fill-current" />
															</button>
															<button
																type="button"
																title="删除"
																onClick={() =>
																	updateDayItem(day, item.id, () => null)
																}
																className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-fill-hover hover:text-destructive"
															>
																<Trash2 className="size-2.5" />
															</button>
														</div>
													</div>

													{/* Expanded linked workspaces + inline subtasks */}
													{isExpanded && (
														<div className="mt-2 space-y-1 border-t border-border/40 pt-1.5 pl-1">
															{linkedList.length > 0 && (
																<div className="flex flex-wrap gap-1 pb-1">
																	{linkedList.map((ws) => {
																		const liveName = resolveWorkspaceName(
																			ws.id,
																			ws.name,
																		);
																		const act =
																			workspaceActivityById.get(ws.id) ??
																			"idle";
																		const isRunning = act === "working";
																		return (
																			<button
																				key={ws.id}
																				type="button"
																				onClick={() => onOpenWorkspace(ws.id)}
																				className={cn(
																					"inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.25 text-[10px] hover:underline",
																					isRunning
																						? "border-emerald-400/60 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
																						: "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300",
																				)}
																			>
																				{isRunning ? (
																					<span className="relative flex size-1.5 shrink-0">
																						<span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
																						<span className="relative inline-flex size-1.5 rounded-full bg-emerald-400" />
																					</span>
																				) : (
																					<Link2 className="size-2.5 shrink-0" />
																				)}
																				<span className="truncate">
																					{liveName}
																				</span>
																			</button>
																		);
																	})}
																</div>
															)}
															{(item.subtasks ?? []).map((sub) => (
																<div
																	key={sub.id}
																	className="group/sub flex items-center gap-1.5 text-[11px]"
																>
																	<button
																		type="button"
																		onClick={() =>
																			updateDayItem(day, item.id, (it) => ({
																				...it,
																				subtasks: (it.subtasks ?? []).map(
																					(s) =>
																						s.id === sub.id
																							? { ...s, done: !s.done }
																							: s,
																				),
																			}))
																		}
																		className="shrink-0 text-muted-foreground hover:text-foreground"
																	>
																		{sub.done ? (
																			<CheckCircle2 className="size-3 text-emerald-500" />
																		) : (
																			<Circle className="size-3" />
																		)}
																	</button>
																	<EditableSubtaskTitle
																		title={sub.title}
																		className={cn(
																			"truncate",
																			sub.done &&
																				"text-muted-foreground line-through",
																		)}
																		onSave={(title) =>
																			updateDayItem(day, item.id, (it) => ({
																				...it,
																				subtasks: (it.subtasks ?? []).map(
																					(s) =>
																						s.id === sub.id
																							? { ...s, title }
																							: s,
																				),
																			}))
																		}
																	/>
																	<button
																		type="button"
																		onClick={() =>
																			updateDayItem(day, item.id, (it) => ({
																				...it,
																				subtasks: (it.subtasks ?? []).filter(
																					(s) => s.id !== sub.id,
																				),
																			}))
																		}
																		className="text-muted-foreground/60 hover:text-destructive"
																	>
																		<Trash2 className="size-2.5" />
																	</button>
																</div>
															))}
															<input
																type="text"
																value={subDraftByCard[item.id] ?? ""}
																onChange={(e) =>
																	setSubDraftByCard((prev) => ({
																		...prev,
																		[item.id]: e.target.value,
																	}))
																}
																onKeyDown={(e) => {
																	if (
																		e.key === "Enter" &&
																		!e.nativeEvent.isComposing
																	) {
																		e.preventDefault();
																		const text = (
																			subDraftByCard[item.id] ?? ""
																		).trim();
																		if (!text) return;
																		updateDayItem(day, item.id, (it) => ({
																			...it,
																			subtasks: [
																				...(it.subtasks ?? []),
																				{
																					id: makeId("sub"),
																					title: text,
																					done: false,
																				},
																			],
																		}));
																		setSubDraftByCard((prev) => ({
																			...prev,
																			[item.id]: "",
																		}));
																	}
																}}
																placeholder="+ 添加子目标，回车"
																className="w-full rounded border border-border/50 bg-muted/20 px-1.5 py-0.5 text-[11px] text-foreground outline-none placeholder:text-muted-foreground/50"
															/>
														</div>
													)}
												</div>
											);
										})
									)}
								</div>

								{/* Quick Add Footer inside each day column */}
								<div className="shrink-0 border-t border-border/50 p-1.5">
									<div className="flex items-center gap-1 rounded-md border border-border/50 bg-background/70 px-1.5 py-1">
										<button
											type="button"
											title="点击切换优先级"
											onClick={() => {
												const order: PlanPriority[] = ["P0", "P1", "P2"];
												const next =
													order[(order.indexOf(prioVal) + 1) % order.length] ??
													"P1";
												setPriorityByDate((prev) => ({
													...prev,
													[day.date]: next,
												}));
											}}
											className={cn(
												"shrink-0 rounded px-1 py-0.25 font-mono text-[9px] font-medium",
												PRIORITY_META[prioVal].badgeClass,
											)}
										>
											{prioVal}
										</button>
										<input
											type="text"
											value={draftVal}
											onChange={(e) =>
												setDraftByDate((prev) => ({
													...prev,
													[day.date]: e.target.value,
												}))
											}
											onKeyDown={(e) => {
												if (e.key === "Enter" && !e.nativeEvent.isComposing) {
													e.preventDefault();
													handleQuickAddDayItem(day);
												}
											}}
											placeholder="添加目标..."
											className="min-w-0 flex-1 bg-transparent text-[11px] text-foreground outline-none placeholder:text-muted-foreground/50"
										/>
										{draftVal.trim() && (
											<button
												type="button"
												onClick={() => handleQuickAddDayItem(day)}
												className="shrink-0 text-muted-foreground hover:text-foreground"
											>
												<Plus className="size-3" />
											</button>
										)}
									</div>
								</div>
							</div>
						);
					})}
				</div>
			</div>
		</div>
	);
}
