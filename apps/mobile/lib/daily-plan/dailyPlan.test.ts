import { describe, expect, it } from "bun:test";
import { dayPlanOf, movedToday } from "./dailyPlan";

const goal = (id: string, title: string) => ({
	id,
	priority: "P0" as const,
	title,
	status: "todo" as const,
});

describe("daily plan", () => {
	it("counts a goal and its step for today once", () => {
		const line = { workspace: "w", title: "t", turns: 1, running: false };
		const plan = dayPlanOf({
			day: {
				date: "2026-12-12",
				items: [goal("d1", "难度标签")],
				reviewNote: "",
			},
			projects: [goal("p1", "难度标签 "), goal("p2", "看 case")],
			activity: { goals: { d1: [line], p1: [line] }, unplanned: [] },
		});
		expect(movedToday(plan)).toBe(1);
		expect(plan.reviewDraft).toEqual([]);
	});
});
