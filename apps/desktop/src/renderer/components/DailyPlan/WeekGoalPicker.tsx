import { cn } from "@superset/ui/utils";
import { Plus } from "lucide-react";
import type { PlanItem, PlanSessionLine } from "./types";

const FOCUS = 3;

/** The week's goals as chips: one click makes one of them a goal for today. */
export function WeekGoalPicker({
	projects,
	activity,
	todayItems,
	onPick,
}: {
	projects: PlanItem[];
	activity: Record<string, PlanSessionLine[]>;
	todayItems: PlanItem[];
	onPick: (project: PlanItem) => void;
}) {
	const open = projects.filter(
		(project) => project.status === "todo" || project.status === "in_progress",
	);
	if (open.length === 0) return null;
	const picked = new Set(
		todayItems
			.filter((item) => item.status !== "dropped")
			.map((item) => item.title.trim().toLowerCase()),
	);
	const openToday = todayItems.filter(
		(item) => item.status === "todo" || item.status === "in_progress",
	).length;
	const full = openToday >= FOCUS;
	return (
		<div className="space-y-1.5 rounded-lg border border-border/60 px-3.5 py-2.5">
			<div className="text-xs text-muted-foreground">
				本周核心目标 · 今天推进 {openToday}/{FOCUS}
				{full ? "，已经排满" : "，点一个加到今天"}
			</div>
			<div className="flex flex-wrap gap-1.5">
				{open.map((project) => {
					const isPicked = picked.has(project.title.trim().toLowerCase());
					return (
						<button
							key={project.id}
							type="button"
							disabled={isPicked || full}
							onClick={() => onPick(project)}
							className={cn(
								"inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors",
								isPicked
									? "border-emerald-500/40 text-emerald-400"
									: "border-border/60 text-foreground/90 hover:bg-fill-hover disabled:opacity-40",
							)}
						>
							{isPicked ? null : <Plus className="size-3" />}
							<span>{project.title}</span>
							{activity[project.id] ? (
								<span className="size-1.5 rounded-full bg-emerald-400" />
							) : null}
						</button>
					);
				})}
			</div>
		</div>
	);
}
