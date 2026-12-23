import { Button } from "@superset/ui/button";
import { useMemo } from "react";
import type { TodayPlan } from "renderer/components/DailyPlan/hooks/useTodayPlan";
import {
	type PlanItem,
	type PlanSessionLine,
	type PlanWorkspaceLink,
	RECURRING_DAYS,
	RECURRING_OPTIONS,
} from "renderer/components/DailyPlan/types";
import { goalWorkspaces } from "renderer/components/DailyPlan/utils/goalWorkspaces";
import { SECTION_LABEL_CLASS } from "../../constants";
import { FocusGoalCard } from "./components/FocusGoalCard";
import { PlanNotice } from "./components/PlanNotice";
import { UnplannedWork } from "./components/UnplannedWork";
import type { GoalScope } from "./components/UnplannedWork/components/AssignGoalMenu";
import { WeekGoalChips } from "./components/WeekGoalChips";
import { useWorkspaceDirectory } from "./hooks/useWorkspaceDirectory";

const isOpenGoal = (item: PlanItem) =>
	item.status === "todo" || item.status === "in_progress";
const titleKey = (item: PlanItem) => item.title.trim().toLowerCase();

/** Today's goals with what ran on them, the week's goals to add, and work off the plan. */
export function TodayGoals({
	plan,
	busy,
	run,
	onOpenPlan,
	onOpenWorkspace,
	onLink,
	onUnlink,
	onCreateWorkspace,
}: {
	plan: TodayPlan;
	busy: boolean;
	run: (body: Record<string, unknown>, success?: string) => Promise<boolean>;
	onOpenPlan: () => void;
	onOpenWorkspace: (workspaceId: string, session?: PlanSessionLine) => void;
	onLink: (
		scope: GoalScope,
		item: PlanItem,
		workspace: PlanWorkspaceLink,
	) => void;
	onUnlink: (item: PlanItem, workspace: PlanWorkspaceLink) => void;
	onCreateWorkspace: (item: PlanItem) => void;
}) {
	const directory = useWorkspaceDirectory();
	const linkable = useMemo(
		() => directory.workspaces.filter((ws) => !ws.archived),
		[directory],
	);
	const unplannedIds = useMemo(
		() => new Set(plan.activity.unplanned.map((ws) => ws.workspaceId)),
		[plan.activity.unplanned],
	);
	const items = plan.day.items.filter((item) => item.status !== "dropped");
	const onToday = new Set(plan.day.items.map(titleKey));
	const uncarried = plan.carryOver.items.filter(
		(item) => !onToday.has(titleKey(item)),
	).length;
	const candidates = plan.projects.filter(
		(project) => isOpenGoal(project) && !onToday.has(titleKey(project)),
	);

	const cards = items.map((item) => ({
		item,
		workspaces: goalWorkspaces(
			item,
			plan.activity.goals[item.id] ?? [],
			directory,
		),
	}));

	return (
		<div className="space-y-6 px-8 py-6 md:min-h-0 md:overflow-y-auto">
			{uncarried > 0 || plan.longRunning.length > 0 ? (
				<div className="space-y-2">
					{uncarried > 0 ? (
						<PlanNotice
							text={`昨天还有 ${uncarried} 个没完成`}
							action="顺延到今天"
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
				</div>
			) : null}

			<section className="space-y-2">
				<div className={SECTION_LABEL_CLASS}>今天推进</div>
				{cards.map(({ item, workspaces }) => (
					<FocusGoalCard
						key={item.id}
						item={item}
						workspaces={workspaces}
						linking={{
							workspaces: linkable.filter(
								(ws) => !workspaces.some(({ id }) => id === ws.id),
							),
							unplannedIds,
							onLink: (workspace) => onLink("day", item, workspace),
							onCreate: () => onCreateWorkspace(item),
						}}
						disabled={busy}
						onOpenWorkspace={onOpenWorkspace}
						onUnlink={({ id, name }) => onUnlink(item, { id, name })}
						onToggleDone={() =>
							void run({
								action: "set-status",
								itemId: item.id,
								status: item.status === "done" ? "todo" : "done",
							})
						}
						onMakeRecurring={(frequency) =>
							void run(
								{
									action: "make-recurring",
									itemId: item.id,
									rule: { frequency, days: RECURRING_DAYS },
								},
								`「${item.title}」改成了周期任务，接下来 ${RECURRING_DAYS} 天按${RECURRING_OPTIONS.find((option) => option.value === frequency)?.label}排上`,
							)
						}
					/>
				))}
				{candidates.length > 0 ? (
					<WeekGoalChips
						projects={candidates}
						activity={plan.activity.goals}
						disabled={busy}
						onPick={(project) =>
							void run(
								{ action: "pick-today", itemId: project.id },
								`「${project.title}」加到了今天`,
							)
						}
					/>
				) : null}
				{items.length === 0 && candidates.length === 0 ? (
					<div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border px-4 py-4">
						<div className="space-y-1">
							<div className="text-[13px] text-foreground">今天还没挑目标</div>
							<div className="text-xs text-muted-foreground">
								本周核心目标里也没有待推进的，先到完整计划里定一个
							</div>
						</div>
						<Button size="xs" variant="outline" onClick={onOpenPlan}>
							打开完整计划
						</Button>
					</div>
				) : null}
			</section>

			{plan.activity.unplanned.length > 0 ? (
				<UnplannedWork
					workspaces={plan.activity.unplanned}
					goals={[
						...items.map((item) => ({ item, scope: "day" as const })),
						...candidates.map((item) => ({ item, scope: "week" as const })),
					]}
					disabled={busy}
					onOpen={onOpenWorkspace}
					onAssign={({ item, scope }, workspace) =>
						onLink(scope, item, workspace)
					}
				/>
			) : null}
		</div>
	);
}
