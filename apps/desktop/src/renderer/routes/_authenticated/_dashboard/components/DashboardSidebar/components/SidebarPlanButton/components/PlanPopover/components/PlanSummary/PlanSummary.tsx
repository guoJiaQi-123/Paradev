import { Button } from "@superset/ui/button";
import { Input } from "@superset/ui/input";
import type { TodayPlan } from "renderer/components/DailyPlan/hooks/useTodayPlan";
import { PlanGoalRow } from "renderer/components/DailyPlan/PlanGoalRow";
import type { PlanItem } from "renderer/components/DailyPlan/types";
import { WeekGoalPicker } from "renderer/components/DailyPlan/WeekGoalPicker";
import { PlanNotice } from "./components/PlanNotice";

const FOCUS = 3;
const SECTION_TITLE_CLASS =
	"flex items-center gap-1.5 px-2 pb-1 text-[11px] font-medium text-muted-foreground";
const isOpenGoal = (item: PlanItem) =>
	item.status === "todo" || item.status === "in_progress";
const titleKey = (item: PlanItem) => item.title.trim().toLowerCase();

/** The plan of today: what to push, the week's goals to pick from, and the review. */
export function PlanSummary({
	plan,
	busy,
	run,
	learned,
	next,
	setLearned,
	setNext,
}: {
	plan: TodayPlan;
	busy: boolean;
	run: (body: Record<string, unknown>, success?: string) => Promise<void>;
	learned: string;
	next: string;
	setLearned: (value: string) => void;
	setNext: (value: string) => void;
}) {
	const items = plan.day.items.filter((item) => item.status !== "dropped");
	const done = items.filter((item) => item.status === "done").length;
	const openToday = items.filter(isOpenGoal).length;
	const onToday = new Set(plan.day.items.map(titleKey));
	const uncarried = plan.carryOver.items.filter(
		(item) => !onToday.has(titleKey(item)),
	).length;
	const review = plan.day.reviewNote?.trim() ?? "";
	const draft = plan.reviewDraft;

	return (
		<>
			{uncarried > 0 ? (
				<PlanNotice
					text={`昨天还有 ${uncarried} 个没完成`}
					action="顺延"
					disabled={busy}
					onClick={() =>
						void run(
							{ action: "carry-over" },
							"已顺延；连着 3 天以上的收进了本周核心目标",
						)
					}
				/>
			) : null}
			{plan.longRunning.length > 0 ? (
				<PlanNotice
					text={`${plan.longRunning.length} 个目标连着排了 3 天以上，更像几周的项目`}
					action="收进本周"
					disabled={busy}
					onClick={() =>
						void run(
							{ action: "promote-to-week", itemIds: plan.longRunning },
							"已收进本周核心目标",
						)
					}
				/>
			) : null}

			<section>
				<div className={SECTION_TITLE_CLASS}>
					今天推进
					<span className="tabular-nums text-muted-foreground/70">
						{done}/{items.length}
					</span>
				</div>
				{items.length === 0 ? (
					<div className="px-2 py-1 text-xs text-muted-foreground">
						还没挑要推进的目标
					</div>
				) : (
					items.map((item) => (
						<PlanGoalRow
							key={item.id}
							item={item}
							sessions={plan.activity.goals[item.id]}
							disabled={busy}
							onToggleDone={() =>
								void run({
									action: "set-status",
									itemId: item.id,
									status: item.status === "done" ? "todo" : "done",
								})
							}
						/>
					))
				)}
				{plan.activity.unplanned.length > 0 ? (
					<div
						className="truncate px-2 pt-1 text-xs text-muted-foreground"
						title={plan.activity.unplanned
							.map((workspace) => workspace.name)
							.join("\n")}
					>
						计划外：
						{plan.activity.unplanned
							.map((workspace) => workspace.name)
							.join("、")}
					</div>
				) : null}
			</section>

			{openToday < FOCUS ? (
				<WeekGoalPicker
					projects={plan.projects}
					activity={plan.activity.goals}
					todayItems={plan.day.items}
					onPick={(project) =>
						void run(
							{ action: "pick-today", itemId: project.id },
							`「${project.title}」加到了今天`,
						)
					}
				/>
			) : null}

			<section className="space-y-1.5">
				<div className={SECTION_TITLE_CLASS}>
					今日复盘
					{review ? <span className="text-emerald-400">已写</span> : null}
				</div>
				{review ? (
					<div className="line-clamp-6 whitespace-pre-line rounded-md bg-foreground/[0.04] px-2.5 py-2 text-xs text-muted-foreground">
						{review}
					</div>
				) : (
					<>
						{draft.length > 0 ? (
							<ul className="space-y-0.5 rounded-md bg-foreground/[0.04] px-2.5 py-2 text-xs text-foreground/90">
								{draft.map((line) => (
									<li key={line}>{line.replace(/^- /, "")}</li>
								))}
							</ul>
						) : (
							<div className="px-2 text-xs text-muted-foreground">
								今天还没有会话记录，写两句也行
							</div>
						)}
						<Input
							className="h-8 text-xs"
							placeholder="学到了（可不填）"
							value={learned}
							onChange={(event) => setLearned(event.target.value)}
						/>
						<Input
							className="h-8 text-xs"
							placeholder="下次改进（可不填）"
							value={next}
							onChange={(event) => setNext(event.target.value)}
						/>
						<Button
							size="sm"
							className="w-full"
							disabled={
								busy || (draft.length === 0 && !learned.trim() && !next.trim())
							}
							onClick={() =>
								void run(
									{
										action: "write-review",
										done: draft,
										learned: learned.trim(),
										next: next.trim(),
									},
									"复盘已保存，也写进了成长日志",
								)
							}
						>
							保存复盘
						</Button>
					</>
				)}
			</section>
		</>
	);
}
