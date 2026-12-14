import { LuPlus } from "react-icons/lu";
import type {
	PlanItem,
	PlanSessionLine,
} from "renderer/components/DailyPlan/types";

/** The free focus slots of today, filled with one click from the week's open goals. */
export function OpenSlots({
	free,
	projects,
	activity,
	disabled,
	onPick,
}: {
	free: number;
	projects: PlanItem[];
	activity: Record<string, PlanSessionLine[]>;
	disabled: boolean;
	onPick: (project: PlanItem) => void;
}) {
	return (
		<div className="space-y-2 rounded-lg border border-dashed border-border px-3 py-2.5">
			<div className="text-xs text-muted-foreground">
				还能再挑 {free} 个 · 从本周核心目标里选
			</div>
			<div className="flex flex-wrap gap-1.5">
				{projects.map((project) => (
					<button
						key={project.id}
						type="button"
						disabled={disabled}
						onClick={() => onPick(project)}
						title={project.title}
						className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/70 px-2 py-1 text-xs text-foreground/90 transition-colors hover:border-emerald-500/50 hover:bg-emerald-500/[0.06] hover:text-foreground disabled:opacity-50"
					>
						<LuPlus className="size-3 shrink-0 text-muted-foreground" />
						<span className="truncate">{project.title}</span>
						{activity[project.id] ? (
							<span
								className="size-1.5 shrink-0 rounded-full bg-emerald-400"
								title="今天有推进"
							/>
						) : null}
					</button>
				))}
			</div>
		</div>
	);
}
