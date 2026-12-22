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

	it("counts a sidebar group's workspaces toward the goal the group is linked to", () => {
		const goal = {
			id: "g1",
			title: "回流数据 bad case",
			status: "in_progress",
			groups: [{ tag: "new group-2", projectId: "p1" }],
		};
		const session = Object.values(day.ws2?.sessions ?? {})[0];
		if (!session) throw new Error("fixture");
		const grouped = (projectId: string): DayActivity => ({
			ws3: {
				name: "分类体系调研",
				projectId,
				tags: ["new group-2"],
				sessions: { t9: { ...session, chatSessionId: "chat-9" } },
			},
		});
		expect(planDayActivity([goal], grouped("p1")).goals.g1).toMatchObject([
			{ workspaceId: "ws3", chatSessionId: "chat-9", terminalId: "t9" },
		]);
		expect(planDayActivity([goal], grouped("p2")).goals.g1).toBeUndefined();
	});

	it("names a chat by its agent when its title only repeats the goal, and cuts a long one", () => {
		const titled = (title: string): DayActivity => ({
			ws1: {
				name: "复盘",
				sessions: {
					t: { agent: "codex", title, turns: 1, lastAt: 1, running: false },
				},
			},
		});
		const goal = {
			id: "g",
			title: "整理数据质量问题",
			status: "todo",
			workspaceId: "ws1",
		};
		const title = (raw: string) =>
			planDayActivity([goal], titled(raw)).goals.g?.[0]?.title;
		expect(title("[P0] 整理数据质量问题\n\n请你看下 https://example.com")).toBe(
			"Codex 会话",
		);
		expect(title("看".repeat(60))).toBe(`${"看".repeat(40)}…`);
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
