import { Button } from "@superset/ui/button";
import { DialogClose, DialogTitle } from "@superset/ui/dialog";
import { cn } from "@superset/ui/utils";
import { LuArrowUpRight, LuX } from "react-icons/lu";
import type { TodayPlan } from "renderer/components/DailyPlan/hooks/useTodayPlan";
import {
	getIsoWeekKey,
	WEEKDAYS_ZH,
} from "renderer/components/DailyPlan/types";
import { useNow } from "renderer/hooks/useNow";
import { type ReviewState, reviewState } from "../../../../utils/reviewState";
import { FocusMeter } from "./components/FocusMeter";

const REVIEW_HINT: Record<ReviewState, { text: string; className: string }> = {
	written: {
		text: "复盘已写",
		className: "text-emerald-700 dark:text-emerald-400",
	},
	due: { text: "该写复盘了", className: "text-amber-700 dark:text-amber-400" },
	later: { text: "18:00 后写复盘", className: "text-muted-foreground" },
};

function dayTitle(date: string): string {
	const [y, m, d] = date.split("-").map(Number);
	const weekday = WEEKDAYS_ZH[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
	return `${m}月${d}日 ${weekday}`;
}

/** The day, how far its goals got, and whether the review is due. */
export function PlanDialogHeader({
	date,
	plan,
	onOpenPlan,
}: {
	date: string;
	plan: TodayPlan | undefined;
	onOpenPlan: () => void;
}) {
	const now = useNow(60_000);
	const week = Number(getIsoWeekKey(date).split("-W")[1]);
	const items =
		plan?.day.items.filter((item) => item.status !== "dropped") ?? [];
	const done = items.filter((item) => item.status === "done").length;
	const hint = plan ? REVIEW_HINT[reviewState(plan.day.reviewNote, now)] : null;
	return (
		<div className="flex shrink-0 items-start justify-between gap-4 border-b px-8 pt-6 pb-5">
			<div className="min-w-0 space-y-1.5">
				<div className="text-xs font-medium text-muted-foreground">
					计划与复盘 · 第 {week} 周
				</div>
				<DialogTitle className="text-2xl font-semibold tracking-tight">
					{dayTitle(date)}
				</DialogTitle>
				{plan ? (
					<div className="flex items-center gap-3 pt-0.5 text-[13px]">
						<FocusMeter items={items} activity={plan.activity.goals} />
						<span className="tabular-nums text-muted-foreground">
							{items.length === 0
								? "还没挑目标"
								: `完成 ${done}/${items.length}`}
						</span>
						{hint ? (
							<>
								<span aria-hidden className="h-3 w-px bg-border" />
								<span className={cn(hint.className)}>{hint.text}</span>
							</>
						) : null}
					</div>
				) : null}
			</div>
			<div className="-mr-2 flex shrink-0 items-center gap-0.5">
				<Button
					variant="ghost"
					size="xs"
					onClick={onOpenPlan}
					className="text-muted-foreground"
				>
					完整计划
					<LuArrowUpRight />
				</Button>
				<DialogClose asChild>
					<Button
						variant="ghost"
						size="icon-xs"
						aria-label="关闭"
						className="text-muted-foreground"
					>
						<LuX className="size-4" />
					</Button>
				</DialogClose>
			</div>
		</div>
	);
}
