import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "@superset/ui/dropdown-menu";
import { LuLink } from "react-icons/lu";
import type { PlanItem } from "renderer/components/DailyPlan/types";

export type GoalScope = "day" | "week";

export interface AssignableGoal {
	item: PlanItem;
	scope: GoalScope;
}

const SCOPES: { scope: GoalScope; label: string }[] = [
	{ scope: "day", label: "今天推进" },
	{ scope: "week", label: "本周核心目标" },
];

/** Files a workspace that ran off the plan under one of the goals. */
export function AssignGoalMenu({
	name,
	goals,
	disabled,
	onAssign,
}: {
	name: string;
	goals: AssignableGoal[];
	disabled: boolean;
	onAssign: (goal: AssignableGoal) => void;
}) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				disabled={disabled}
				aria-label={`把「${name}」归到目标`}
				title="归到目标"
				className="flex w-6 shrink-0 items-center justify-center self-stretch border-l border-border/60 text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground data-[state=open]:text-foreground disabled:opacity-50"
			>
				<LuLink className="size-3" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-72">
				{SCOPES.map(({ scope, label }) => {
					const inScope = goals.filter((goal) => goal.scope === scope);
					if (inScope.length === 0) return null;
					return (
						<div key={scope}>
							<DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
								{label}
							</DropdownMenuLabel>
							{inScope.map((goal) => (
								<DropdownMenuItem
									key={goal.item.id}
									onSelect={() => onAssign(goal)}
									className="text-xs"
								>
									<span className="truncate">{goal.item.title}</span>
								</DropdownMenuItem>
							))}
						</div>
					);
				})}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
