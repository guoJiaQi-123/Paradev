import type {
	DayPlanInsights,
	PlanWorkspaceLink,
} from "renderer/components/DailyPlan/types";
import { SECTION_LABEL_CLASS } from "../../../../constants";
import {
	type AssignableGoal,
	AssignGoalMenu,
} from "./components/AssignGoalMenu";

/** Workspaces that ran sessions today without a goal; each opens, or goes under a goal. */
export function UnplannedWork({
	workspaces,
	goals,
	disabled,
	onOpen,
	onAssign,
}: {
	workspaces: DayPlanInsights["activity"]["unplanned"];
	goals: AssignableGoal[];
	disabled: boolean;
	onOpen: (workspaceId: string) => void;
	onAssign: (goal: AssignableGoal, workspace: PlanWorkspaceLink) => void;
}) {
	return (
		<section className="space-y-2">
			<div className={SECTION_LABEL_CLASS}>
				计划外
				<span className="font-normal text-muted-foreground/60">
					今天有会话、但没关联目标的工作区
				</span>
			</div>
			<div className="flex flex-wrap gap-1.5">
				{workspaces.map((workspace) => (
					<div
						key={workspace.workspaceId}
						className="inline-flex max-w-[260px] items-center overflow-hidden rounded-md bg-foreground/[0.04] text-xs text-muted-foreground"
					>
						<button
							type="button"
							title={workspace.name}
							onClick={() => onOpen(workspace.workspaceId)}
							className="flex min-w-0 items-center gap-1.5 px-2 py-1 transition-colors hover:bg-fill-hover hover:text-foreground"
						>
							<span className="truncate">{workspace.name}</span>
							<span className="shrink-0 tabular-nums text-muted-foreground/60">
								{workspace.sessions.length}
							</span>
						</button>
						{goals.length > 0 ? (
							<AssignGoalMenu
								name={workspace.name}
								goals={goals}
								disabled={disabled}
								onAssign={(goal) =>
									onAssign(goal, {
										id: workspace.workspaceId,
										name: workspace.name,
									})
								}
							/>
						) : null}
					</div>
				))}
			</div>
		</section>
	);
}
