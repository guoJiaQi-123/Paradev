import { cn } from "@superset/ui/utils";
import type {
	PlanItem,
	PlanSessionLine,
} from "renderer/components/DailyPlan/types";

type SlotState = "done" | "running" | "touched" | "todo";

const SLOT_ORDER: SlotState[] = ["done", "running", "touched", "todo"];
const SLOT_CLASS: Record<SlotState, string> = {
	done: "bg-emerald-500",
	running: "bg-emerald-500/50 motion-safe:animate-pulse",
	touched: "bg-emerald-500/30",
	todo: "bg-foreground/15",
};
const SLOT_TEXT: Record<SlotState, string> = {
	done: "完成",
	running: "正在推进",
	touched: "今天有推进",
	todo: "还没动",
};

function slotState(
	item: PlanItem,
	sessions: PlanSessionLine[] = [],
): SlotState {
	if (item.status === "done") return "done";
	if (sessions.some((session) => session.running)) return "running";
	if (sessions.length > 0 || item.status === "in_progress") return "touched";
	return "todo";
}

/** One bar per goal of today, filled as it moves. */
export function FocusMeter({
	items,
	activity,
}: {
	items: PlanItem[];
	activity: Record<string, PlanSessionLine[]>;
}) {
	const slots = items
		.map((item) => ({ item, state: slotState(item, activity[item.id]) }))
		.sort((a, b) => SLOT_ORDER.indexOf(a.state) - SLOT_ORDER.indexOf(b.state));
	if (slots.length === 0) return null;
	return (
		<div className="flex max-w-60 items-center gap-1" aria-hidden>
			{slots.map(({ item, state }) => (
				<span
					key={item.id}
					title={`${item.title} · ${SLOT_TEXT[state]}`}
					className={cn(
						"h-1.5 w-7 min-w-1.5 shrink rounded-full",
						SLOT_CLASS[state],
					)}
				/>
			))}
		</div>
	);
}
