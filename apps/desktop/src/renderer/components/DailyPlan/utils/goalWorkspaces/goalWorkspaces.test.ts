import { describe, expect, test } from "bun:test";
import type { PlanItem, PlanSessionLine } from "../../types";
import {
	goalWorkspaces,
	lastActiveText,
	type PlanWorkspace,
} from "./goalWorkspaces";

const goal = (fields: Partial<PlanItem>): PlanItem => ({
	id: "g",
	priority: "P0",
	title: "看 case",
	status: "todo",
	...fields,
});
const workspace = (
	id: string,
	fields: Partial<PlanWorkspace> = {},
): PlanWorkspace => ({
	id,
	name: `${id} 现名`,
	branch: id,
	projectId: "p1",
	projectName: "vetta",
	tags: [],
	archived: false,
	lastActivityAt: null,
	status: null,
	...fields,
});
const ran = (workspaceId: string, running = false): PlanSessionLine => ({
	workspaceId,
	workspace: workspaceId,
	chatSessionId: `chat-${workspaceId}`,
	terminalId: `t-${workspaceId}`,
	title: "批量复跑",
	turns: 1,
	running,
});
const link = (...ids: string[]) =>
	ids.map((id) => ({ id, name: `${id} 旧名` }));

describe("goalWorkspaces", () => {
	test("lists linked workspaces that did not run today, by their current name", () => {
		const [only] = goalWorkspaces(goal({ workspaces: link("a") }), [], {
			isReady: true,
			workspaces: [workspace("a")],
		});
		expect(only).toMatchObject({
			name: "a 现名",
			presence: "live",
			sessions: [],
			group: null,
		});
	});

	test("puts what needs attention first, then today's, then archived and gone ones", () => {
		const list = goalWorkspaces(
			goal({ workspaces: link("gone", "old", "idle", "ran", "asks") }),
			[ran("ran")],
			{
				isReady: true,
				workspaces: [
					workspace("old", { archived: true }),
					workspace("idle", { lastActivityAt: 9 }),
					workspace("ran"),
					workspace("asks", { status: "permission" }),
				],
			},
		);
		expect(list.map(({ id }) => id)).toEqual([
			"asks",
			"ran",
			"idle",
			"old",
			"gone",
		]);
		expect(list.map(({ presence }) => presence).slice(3)).toEqual([
			"archived",
			"gone",
		]);
	});

	test("does not call a workspace gone before the hosts answered", () => {
		const [only] = goalWorkspaces(
			goal({ workspaces: link("a") }),
			[ran("a", true)],
			{ isReady: false, workspaces: [] },
		);
		expect(only).toMatchObject({
			name: "a 旧名",
			presence: "live",
			status: "working",
		});
	});

	test("brings in a group's members from the group's project once", () => {
		const list = goalWorkspaces(
			goal({
				workspaces: link("a"),
				groups: [{ id: "f", name: "bad case", tag: "bad", projectId: "p1" }],
			}),
			[],
			{
				isReady: true,
				workspaces: [
					workspace("a", { tags: ["bad"] }),
					workspace("b", { tags: ["bad"] }),
					workspace("c", { tags: ["bad"], projectId: "p2" }),
				],
			},
		);
		expect(list.map(({ id, group }) => [id, group])).toEqual([
			["a", null],
			["b", "bad case"],
		]);
	});
});

test("lastActiveText counts Beijing days", () => {
	const now = Date.parse("2026-12-22T01:00:00+08:00");
	expect(lastActiveText(Date.parse("2026-12-21T23:00:00+08:00"), now)).toBe(
		"昨天用过",
	);
	expect(lastActiveText(Date.parse("2026-12-19T12:00:00+08:00"), now)).toBe(
		"3 天前用过",
	);
	expect(lastActiveText(null, now)).toBe("");
});
