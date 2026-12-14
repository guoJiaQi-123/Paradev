import { describe, expect, it } from "bun:test";
import {
	type DayActivity,
	daysOnPlan,
	planDayActivity,
	reviewDraft,
} from "./insights";

const day: DayActivity = {
	ws1: {
		name: "难度标签",
		sessions: {
			a: {
				agent: "codex",
				title: "批量复跑",
				turns: 2,
				lastAt: 2,
				running: false,
			},
			b: { agent: "claude", title: null, turns: 0, lastAt: 3, running: true },
		},
	},
	ws2: {
		name: "Paradev",
		sessions: {
			c: {
				agent: "codex",
				title: "会话搜索",
				turns: 4,
				lastAt: 1,
				running: false,
			},
		},
	},
};

describe("plan insights", () => {
	it("joins goals with what their workspaces ran and drafts the review", () => {
		const goals = [
			{
				id: "g1",
				title: "难度标签",
				status: "in_progress",
				workspaces: [{ id: "ws1" }],
			},
			{ id: "g2", title: "看 case", status: "todo" },
			{ id: "g3", title: "转正材料", status: "done" },
		];
		const activity = planDayActivity(goals, day);
		expect(activity.goals.g1?.map((line) => line.title)).toEqual([
			"Claude 会话",
			"批量复跑",
		]);
		expect(activity.unplanned.map((workspace) => workspace.name)).toEqual([
			"Paradev",
		]);
		expect(reviewDraft(goals, [], activity)).toEqual([
			"- 完成：转正材料",
			"- 推进：难度标签（Claude 会话、批量复跑）",
			"- 计划外：Paradev（会话搜索）",
			"- 没动：看 case",
		]);
	});

	it("counts the plans in a row a goal stayed open on", () => {
		const plan = (status: string) => ({
			items: [{ title: " 难度标签", status }],
		});
		expect(
			daysOnPlan("难度标签", [
				plan("todo"),
				plan("in_progress"),
				plan("done"),
				plan("todo"),
			]),
		).toBe(2);
		expect(daysOnPlan("难度标签", [])).toBe(0);
	});
});
