import { useState } from "react";
import { TbChecklist } from "react-icons/tb";
import { useTodayPlan } from "renderer/components/DailyPlan/hooks/useTodayPlan";
import { useNow } from "renderer/hooks/useNow";
import { PlanDialog } from "./components/PlanDialog";
import { reviewState } from "./utils/reviewState";

export function SidebarPlanButton() {
	const [open, setOpen] = useState(false);
	const { plan } = useTodayPlan();
	const now = useNow(60_000);
	const items =
		plan?.day.items.filter((item) => item.status !== "dropped") ?? [];
	const done = items.filter((item) => item.status === "done").length;
	const reviewDue =
		plan !== undefined && reviewState(plan.day.reviewNote, now) === "due";
	return (
		<>
			<button
				type="button"
				onClick={() => setOpen(true)}
				data-state={open ? "open" : "closed"}
				className="group flex h-7 w-full items-center gap-2 rounded-md px-2 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground data-[state=open]:bg-fill-hover data-[state=open]:text-foreground"
			>
				<TbChecklist
					className="size-4 shrink-0 text-muted-foreground"
					strokeWidth={1.5}
				/>
				<span className="flex-1 text-left">计划与复盘</span>
				{plan ? (
					<span className="text-[11px] tabular-nums text-muted-foreground/70">
						{items.length === 0 ? "未挑" : `${done}/${items.length}`}
					</span>
				) : null}
				{reviewDue ? (
					<span
						className="size-1.5 shrink-0 rounded-full bg-amber-400"
						title="今天的复盘还没写"
					/>
				) : null}
			</button>
			<PlanDialog open={open} onOpenChange={setOpen} />
		</>
	);
}
