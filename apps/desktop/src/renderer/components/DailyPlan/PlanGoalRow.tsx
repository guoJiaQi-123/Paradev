import { cn } from "@superset/ui/utils";
import type { ReactNode } from "react";
import { LuCheck } from "react-icons/lu";
import { GoalActivity } from "./GoalActivity";
import type { PlanItem, PlanSessionLine } from "./types";

/** A goal with a done box, an optional line under its title, and what its workspaces ran today. */
export function PlanGoalRow({
	item,
	sessions,
	meta,
	trailing,
	disabled,
	onToggleDone,
}: {
	item: PlanItem;
	sessions?: PlanSessionLine[];
	meta?: ReactNode;
	trailing?: ReactNode;
	disabled?: boolean;
	onToggleDone: () => void;
}) {
	const done = item.status === "done";
	return (
		<div className="flex items-start gap-2 rounded-md px-2 py-1.5">
			<button
				type="button"
				aria-label={done ? "标为未完成" : "标为完成"}
				aria-pressed={done}
				disabled={disabled}
				onClick={onToggleDone}
				className={cn(
					"mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border transition-colors disabled:opacity-50",
					done
						? "border-emerald-500 bg-emerald-500 text-white"
						: "border-muted-foreground/50 hover:border-foreground",
				)}
			>
				{done ? <LuCheck className="size-3" /> : null}
			</button>
			<div className="min-w-0 flex-1">
				<div
					className={cn(
						"truncate text-[13px] text-foreground",
						done && "text-muted-foreground line-through",
					)}
					title={item.title}
				>
					{item.title}
				</div>
				{meta ? (
					<div className="text-[11px] text-muted-foreground">{meta}</div>
				) : null}
				{sessions && sessions.length > 0 ? (
					<GoalActivity sessions={sessions} isToday />
				) : null}
			</div>
			{trailing}
		</div>
	);
}
