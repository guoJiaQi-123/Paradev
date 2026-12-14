import { describe, expect, it } from "bun:test";
import { dueCards, eveningCard, morningCard } from "./plan-push";

const beijing = (clock: string) => Date.parse(`2026-12-12T${clock}:00+08:00`);
const goal = (title: string, status = "todo") => ({ title, status });

describe("dueCards", () => {
	it("sends each card once a day from its time, the morning one until noon", () => {
		expect(dueCards(beijing("09:00"), {}, {})).toEqual([]);
		expect(dueCards(beijing("09:30"), {}, {})).toEqual(["morning"]);
		expect(dueCards(beijing("12:30"), {}, {})).toEqual([]);
		expect(dueCards(beijing("21:05"), {}, { morning: "2026-12-12" })).toEqual([
			"evening",
		]);
		expect(dueCards(beijing("21:05"), {}, { evening: "2026-12-12" })).toEqual(
			[],
		);
		expect(
			dueCards(
				beijing("22:00"),
				{ planMorning: null, planEvening: "22:00" },
				{},
			),
		).toEqual(["evening"]);
	});
});

describe("plan cards", () => {
	it("asks for the day's goals only while fewer than three are open", () => {
		const card = morningCard({
			day: { items: [goal("看 case"), goal("旧的", "done")], reviewNote: "" },
			projects: [goal("难度标签"), goal("<b>转正</b>", "done")],
			reviewDraft: [],
		});
		expect(card?.lines).toEqual(["**已排**：看 case", "**本周核心目标**"]);
		expect(card?.body).toBe("- 难度标签");
		expect(
			morningCard({
				day: { items: [goal("a"), goal("b"), goal("c")], reviewNote: "" },
				projects: [],
				reviewDraft: [],
			}),
		).toBeNull();
	});

	it("sends the review draft only when no review is written", () => {
		const summary = {
			day: { items: [], reviewNote: "" },
			projects: [],
			reviewDraft: ["- 推进：难度标签（批量复跑）"],
		};
		expect(eveningCard(summary)?.body).toBe("- 推进：难度标签（批量复跑）");
		expect(
			eveningCard({ ...summary, day: { items: [], reviewNote: "写了" } }),
		).toBeNull();
		expect(eveningCard({ ...summary, reviewDraft: [] })).toBeNull();
	});
});
