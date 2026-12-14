import { cn } from "@superset/ui/utils";
import type {
	PlanItem,
	PlanSessionLine,
} from "renderer/components/DailyPlan/types";
import { FOCUS } from "../../../../constants";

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

/** One bar per goal of today, filled as it moves; dim bars are free focus slots. */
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
	const free = Array.from(
		{ length: Math.max(0, FOCUS - items.length) },
		(_, index) => `free-${index}`,
	);
	return (
		<div className="flex items-center gap-1" aria-hidden>
			{slots.map(({ item, state }) => (
				<span
					key={item.id}
					title={`${item.title} · ${SLOT_TEXT[state]}`}
					className={cn("h-1.5 w-7 rounded-full", SLOT_CLASS[state])}
				/>
			))}
			{free.map((key) => (
				<span
					key={key}
					title="空位"
					className="h-1.5 w-7 rounded-full bg-foreground/[0.08]"
				/>
			))}
		</div>
	);
}
