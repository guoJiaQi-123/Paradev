import { describe, expect, it } from "bun:test";
import { dayPlanOf } from "@/lib/daily-plan/dailyPlan";
import { planStripText } from "./planStripText";

const at = (clock: string) => Date.parse(`2026-12-12T${clock}:00+08:00`);
const line = { workspace: "w", title: "t", turns: 1, running: false };

describe("planStripText", () => {
	it("says what moved, and asks for the review only in the evening", () => {
		const empty = dayPlanOf({
			day: { date: "2026-12-12", items: [], reviewNote: "" },
		});
		expect(planStripText(empty, at("09:30"))).toBe("今天 · 还没挑要推进的目标");
		const moved = dayPlanOf({
			day: {
				date: "2026-12-12",
				items: [{ id: "g", priority: "P0", title: "难度标签", status: "todo" }],
				reviewNote: "",
			},
			activity: { goals: { g: [line] }, unplanned: [] },
		});
		expect(planStripText(moved, at("15:00"))).toBe("今天 · 1 个目标有进展");
		expect(planStripText(moved, at("21:00"))).toBe(
			"今天 · 1 个目标有进展 · 复盘未写",
		);
		expect(
			planStripText(
				{ ...moved, day: { ...moved.day, reviewNote: "x" } },
				at("21:00"),
			),
		).toBe("今天 · 1 个目标有进展 · 已复盘");
	});
});
