import { describe, expect, test } from "bun:test";
import type { PlanItem } from "../../types";
import { linkedGoals } from "./linkedGoals";

const goal = (id: string, extra: Partial<PlanItem> = {}): PlanItem => ({
	id,
	priority: "P1",
	title: id,
	status: "todo",
	...extra,
});
const workspace = { id: "ws1", projectId: "p1", tags: ["benchmark"] };

describe("linkedGoals", () => {
	test("finds goals by workspace or by the folder the workspace is in", () => {
		const today = [
			goal("a", { workspaces: [{ id: "ws1", name: "x" }] }),
			goal("b", { workspaceId: "other" }),
			goal("c", {
				groups: [{ id: "g", name: "g", tag: "benchmark", projectId: "p1" }],
			}),
			goal("d", {
				groups: [{ id: "g", name: "g", tag: "benchmark", projectId: "p2" }],
			}),
			goal("e", { workspaceId: "ws1", status: "dropped" }),
		];
		expect(linkedGoals(today, [], workspace).map((g) => g.item.id)).toEqual([
			"a",
			"c",
		]);
	});

	test("lists a week goal once when today already has it", () => {
		const link = { workspaceId: "ws1" };
		const result = linkedGoals(
			[goal("Same", link)],
			[goal("same ", link), goal("week-only", link)],
			workspace,
		);
		expect(result.map((g) => [g.item.title.trim(), g.scope])).toEqual([
			["Same", "today"],
			["week-only", "week"],
		]);
	});
});
