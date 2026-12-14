import { toast } from "@superset/ui/sonner";
import { useNavigate } from "@tanstack/react-router";
import { useTodayPlan } from "renderer/components/DailyPlan/hooks/useTodayPlan";
import { PlanGoalRow } from "renderer/components/DailyPlan/PlanGoalRow";
import type { PlanItemStatus } from "renderer/components/DailyPlan/types";
import {
	type GoalWorkspace,
	linkedGoals,
} from "renderer/components/DailyPlan/utils/linkedGoals";
import { MenuGroup } from "../MenuGroup";

const FOCUS = 3;
const STATUS_TEXT: Record<PlanItemStatus, string> = {
	todo: "待开始",
	in_progress: "进行中",
	done: "已完成",
	dropped: "已放弃",
};

/** The plan goals this workspace is linked to, shown only when there are some. */
export function LinkedGoalsSection({
	workspace,
	enabled,
}: {
	workspace: GoalWorkspace;
	enabled: boolean;
}) {
	const navigate = useNavigate();
	const { plan, act } = useTodayPlan({ enabled });
	if (!plan) return null;
	const goals = linkedGoals(plan.day.items, plan.projects, workspace);
	if (goals.length === 0) return null;
	const openToday = plan.day.items.filter(
		(item) => item.status === "todo" || item.status === "in_progress",
	).length;
	const run = (body: Record<string, unknown>, success?: string) =>
		act(body).then(
			() => {
				if (success) toast.success(success);
			},
			(error: unknown) =>
				toast.error(
					`没有保存：${error instanceof Error ? error.message : String(error)}`,
				),
		);
	return (
		<MenuGroup
			title="关联目标"
			count={goals.length}
			actions={
				<button
					type="button"
					onClick={() => void navigate({ to: "/plan" })}
					className="h-6 rounded-sm px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
				>
					打开计划
				</button>
			}
		>
			<div>
				{goals.map(({ item, scope }) => (
					<PlanGoalRow
						key={item.id}
						item={item}
						sessions={plan.activity.goals[item.id]}
						meta={`${scope === "today" ? "今天推进" : "本周核心目标"} · ${STATUS_TEXT[item.status]}`}
						onToggleDone={() =>
							void run({
								action: "set-status",
								itemId: item.id,
								status: item.status === "done" ? "todo" : "done",
							})
						}
						trailing={
							scope === "week" &&
							item.status !== "done" &&
							openToday < FOCUS ? (
								<button
									type="button"
									onClick={() =>
										void run(
											{ action: "pick-today", itemId: item.id },
											`「${item.title}」加到了今天`,
										)
									}
									className="shrink-0 rounded-sm px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
								>
									＋今天
								</button>
							) : null
						}
					/>
				))}
			</div>
		</MenuGroup>
	);
}
