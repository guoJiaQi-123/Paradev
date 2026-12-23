import { cn } from "@superset/ui/utils";
import { ChevronDown, FileText } from "lucide-react";
import { useMemo, useState } from "react";
import { useToday } from "./hooks/useToday";
import {
	getIsoWeekKey,
	type MonthDaySummary,
	type MonthPlanRecord,
	type PlanItem,
	PRIORITY_META,
	subtaskProgress,
	WEEKDAYS_MON_FIRST,
} from "./types";

interface MonthCalendarViewProps {
	monthPlan: MonthPlanRecord;
	days: MonthDaySummary[];
	onPersistMonth: (next: MonthPlanRecord, immediate?: boolean) => void;
	onOpenDay: (date: string) => void;
	onOpenWeek: (weekKey: string) => void;
	renderGoalList: (
		items: PlanItem[],
		onChange: (updater: (prev: PlanItem[]) => PlanItem[]) => void,
	) => React.ReactNode;
}

interface CalendarCell {
	date: string | null;
	dayNum: number | null;
	summary: MonthDaySummary | null;
}

export function MonthCalendarView({
	monthPlan,
	days,
	onPersistMonth,
	onOpenDay,
	onOpenWeek,
	renderGoalList,
}: MonthCalendarViewProps) {
	const today = useToday();
	const [monthPanelOpen, setMonthPanelOpen] = useState(false);

	const { weeksGrid, stats } = useMemo(() => {
		const byDate = new Map(days.map((d) => [d.date, d]));
		const [y, m] = monthPlan.month.split("-").map(Number);
		const first = new Date(Date.UTC(y || 2026, (m || 1) - 1, 1));
		const totalDays = new Date(Date.UTC(y || 2026, m || 1, 0)).getUTCDate();
		// Monday = 0 ... Sunday = 6
		const leadingEmpty = (first.getUTCDay() + 6) % 7;

		const cells: CalendarCell[] = [];
		for (let i = 0; i < leadingEmpty; i += 1) {
			cells.push({ date: null, dayNum: null, summary: null });
		}
		for (let d = 1; d <= totalDays; d += 1) {
			const dateStr = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
			cells.push({
				date: dateStr,
				dayNum: d,
				summary: byDate.get(dateStr) ?? null,
			});
		}
		while (cells.length % 7 !== 0) {
			cells.push({ date: null, dayNum: null, summary: null });
		}

		const weeks: Array<{ weekKey: string; cells: CalendarCell[] }> = [];
		for (let i = 0; i < cells.length; i += 7) {
			const slice = cells.slice(i, i + 7);
			const firstValid = slice.find((c) => c.date)?.date ?? today;
			weeks.push({ weekKey: getIsoWeekKey(firstValid), cells: slice });
		}

		let totalGoals = 0;
		let doneGoals = 0;
		let activeDays = 0;
		for (const d of days) {
			totalGoals += d.total;
			doneGoals += d.done;
			if (d.total > 0 || d.hasReview || d.unplannedCount > 0) activeDays += 1;
		}
		const rate =
			totalGoals > 0 ? Math.round((doneGoals / totalGoals) * 100) : 0;

		return {
			weeksGrid: weeks,
			stats: { totalGoals, doneGoals, activeDays, rate },
		};
	}, [monthPlan.month, days, today]);

	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-hidden">
			{/* Top summary & collapsible Monthly Goals */}
			<div className="shrink-0 border-b border-border/60 bg-muted/10">
				<div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2">
					<button
						type="button"
						onClick={() => setMonthPanelOpen((v) => !v)}
						className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground/90 hover:text-foreground"
					>
						<ChevronDown
							className={cn(
								"size-3.5 transition-transform",
								!monthPanelOpen && "-rotate-90",
							)}
						/>
						<span>本月核心目标 & 月度复盘</span>
						<span className="font-mono text-[11px] font-normal text-muted-foreground">
							({monthPlan.items.filter((i) => i.status === "done").length}/
							{monthPlan.items.filter((i) => i.status !== "dropped").length})
						</span>
					</button>

					<div className="flex items-center gap-3 font-mono text-[11px] text-muted-foreground">
						<span>
							日目标总计{" "}
							<b className="text-foreground">
								{stats.doneGoals}/{stats.totalGoals}
							</b>
						</span>
						<span>
							完成率{" "}
							<b className="text-emerald-700 dark:text-emerald-400">
								{stats.rate}%
							</b>
						</span>
						<span>
							记录天数 <b className="text-foreground">{stats.activeDays}</b> 天
						</span>
					</div>
				</div>

				{monthPanelOpen && (
					<div className="grid max-h-[280px] grid-cols-1 gap-4 overflow-y-auto border-t border-border/40 px-5 py-3 lg:grid-cols-12">
						<div className="lg:col-span-7">
							{renderGoalList(monthPlan.items, (updater) =>
								onPersistMonth(
									{ ...monthPlan, items: updater(monthPlan.items) },
									true,
								),
							)}
						</div>
						<div className="flex flex-col gap-1.5 lg:col-span-5">
							<span className="text-[11px] font-medium text-muted-foreground">
								月度复盘
							</span>
							<textarea
								value={monthPlan.reviewNote}
								onChange={(e) =>
									onPersistMonth({ ...monthPlan, reviewNote: e.target.value })
								}
								rows={6}
								placeholder="记录本月里程碑、亮点和下月重点..."
								className="w-full flex-1 resize-y rounded-lg border border-border/60 bg-background/70 p-2.5 font-mono text-xs leading-relaxed text-foreground outline-none focus:border-ring"
							/>
						</div>
					</div>
				)}
			</div>

			{/* Calendar Grid */}
			<div className="flex min-h-0 flex-1 flex-col overflow-auto p-4">
				{/* Weekday header row */}
				<div className="mb-1.5 grid min-w-[820px] grid-cols-[52px_repeat(7,minmax(0,1fr))] gap-1.5 px-1">
					<div className="text-center font-mono text-[10px] text-muted-foreground/70">
						周次
					</div>
					{WEEKDAYS_MON_FIRST.map((wd) => (
						<div
							key={wd}
							className="text-center text-[11px] font-medium text-muted-foreground"
						>
							{wd}
						</div>
					))}
				</div>

				{/* Week rows */}
				<div className="flex min-w-[820px] flex-1 flex-col gap-1.5">
					{weeksGrid.map((weekRow) => (
						<div
							key={weekRow.weekKey}
							className="grid min-h-[112px] flex-1 grid-cols-[52px_repeat(7,minmax(0,1fr))] gap-1.5"
						>
							{/* Week number link to Week Board */}
							<button
								type="button"
								title={`进入 ${weekRow.weekKey} 周看板`}
								onClick={() => onOpenWeek(weekRow.weekKey)}
								className="flex flex-col items-center justify-center rounded-lg border border-border/40 bg-muted/10 font-mono text-[10px] text-muted-foreground transition-colors hover:border-border hover:bg-muted/30 hover:text-foreground"
							>
								<span>{weekRow.weekKey.split("-")[1]}</span>
							</button>

							{weekRow.cells.map((cell, idx) => {
								if (!cell.date) {
									return (
										<div
											key={`empty-${weekRow.weekKey}-${idx}`}
											className="rounded-lg border border-border/25 bg-muted/5"
										/>
									);
								}
								const isToday = cell.date === today;
								const s = cell.summary;
								const items = s?.items ?? [];
								const total = s?.total ?? 0;
								const done = s?.done ?? 0;
								const pct = total > 0 ? Math.round((done / total) * 100) : 0;

								return (
									<button
										key={cell.date}
										type="button"
										onClick={() => onOpenDay(cell.date as string)}
										className={cn(
											"flex flex-col rounded-lg border p-2 text-left transition-colors hover:border-border hover:bg-muted/30",
											isToday
												? "border-emerald-500/60 bg-emerald-500/[0.05]"
												: "border-border/50 bg-muted/10",
										)}
									>
										<div className="flex w-full items-center justify-between gap-1">
											<span
												className={cn(
													"inline-flex items-center gap-1 font-mono text-xs font-medium",
													isToday
														? "text-emerald-700 dark:text-emerald-400"
														: "text-foreground/90",
												)}
											>
												{cell.dayNum}
												{isToday && (
													<span className="rounded bg-emerald-500/20 px-1 text-[9px]">
														今
													</span>
												)}
											</span>
											<div className="flex items-center gap-1">
												{s?.hasReview && (
													<FileText
														className="size-2.5 text-sky-700/80 dark:text-sky-400/80"
														aria-label="已写复盘"
													/>
												)}
												{total > 0 && (
													<span className="font-mono text-[10px] text-muted-foreground">
														{done}/{total}
													</span>
												)}
											</div>
										</div>

										{total > 0 && (
											<div className="mt-1 h-0.5 w-full overflow-hidden rounded-full bg-muted">
												<div
													className="h-full rounded-full bg-emerald-500"
													style={{ width: `${pct}%` }}
												/>
											</div>
										)}

										<div className="mt-1.5 flex w-full flex-col gap-0.5 overflow-hidden">
											{items.slice(0, 3).map((it) => {
												const sub = subtaskProgress(it);
												return (
													<div
														key={it.id}
														className="flex items-center gap-1 text-[10.5px] leading-tight"
													>
														<span
															className={cn(
																"size-1.5 shrink-0 rounded-full",
																PRIORITY_META[it.priority].dotClass,
																it.status === "done" && "opacity-40",
															)}
														/>
														<span
															className={cn(
																"min-w-0 flex-1 truncate",
																it.status === "done"
																	? "text-muted-foreground/70 line-through"
																	: "text-foreground/85",
															)}
														>
															{it.title}
														</span>
														{sub.total > 0 && (
															<span className="shrink-0 font-mono text-[9px] text-muted-foreground/70">
																{sub.done}/{sub.total}
															</span>
														)}
													</div>
												);
											})}
											{items.length > 3 && (
												<span className="pl-2.5 text-[10px] text-muted-foreground/70">
													+{items.length - 3} 更多
												</span>
											)}
										</div>
									</button>
								);
							})}
						</div>
					))}
				</div>
			</div>
		</div>
	);
}
