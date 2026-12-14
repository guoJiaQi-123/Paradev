import { type DayPlan, movedToday } from "@/lib/daily-plan/dailyPlan";

const EVENING_HOUR = 18;

/** One line on Home for the day plan: what moved, and in the evening whether the review is written. */
export function planStripText(plan: DayPlan, now: number): string {
	const hour = new Date(now + 8 * 3_600_000).getUTCHours();
	const moved = movedToday(plan);
	const reviewed = plan.day.reviewNote.trim() !== "";
	return [
		"今天",
		plan.day.items.length === 0 && moved === 0
			? "还没挑要推进的目标"
			: `${moved} 个目标有进展`,
		reviewed ? "已复盘" : hour >= EVENING_HOUR ? "复盘未写" : "",
	]
		.filter(Boolean)
		.join(" · ");
}
