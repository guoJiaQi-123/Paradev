import { Popover, PopoverContent, PopoverTrigger } from "@superset/ui/popover";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { TbChecklist } from "react-icons/tb";
import { useTodayPlan } from "renderer/components/DailyPlan/hooks/useTodayPlan";
import { PlanPopover } from "./components/PlanPopover";

const REVIEW_HOUR = 18;

export function SidebarPlanButton() {
	const navigate = useNavigate();
	const [open, setOpen] = useState(false);
	const { plan } = useTodayPlan();
	const items =
		plan?.day.items.filter((item) => item.status !== "dropped") ?? [];
	const done = items.filter((item) => item.status === "done").length;
	const beijingHour = (new Date().getUTCHours() + 8) % 24;
	const reviewDue =
		plan !== undefined &&
		!plan.day.reviewNote?.trim() &&
		beijingHour >= REVIEW_HOUR;
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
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
			</PopoverTrigger>
			<PopoverContent
				side="right"
				align="start"
				sideOffset={8}
				className="w-[340px] p-0"
			>
				<PlanPopover
					onOpenPlan={() => {
						setOpen(false);
						void navigate({ to: "/plan" });
					}}
				/>
			</PopoverContent>
		</Popover>
	);
}
