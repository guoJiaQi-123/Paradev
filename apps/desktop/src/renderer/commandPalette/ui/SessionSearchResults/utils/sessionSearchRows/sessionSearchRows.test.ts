import { describe, expect, it } from "bun:test";
import { type SessionSearchHit, sessionSearchRows } from "./sessionSearchRows";

const hit = (sessionId: string, scopeId: string): SessionSearchHit => ({
	sessionId,
	scopeId,
	harness: "codex-acp",
	title: null,
	updatedAt: 0,
	closedAt: null,
});

describe("sessionSearchRows", () => {
	it("marks archived workspaces and drops ones that are gone", () => {
		const rows = sessionSearchRows(
			[[hit("a", "open"), hit("b", "deleted")], [hit("c", "hidden")]],
			new Map([
				["open", "vetta-v2"],
				["hidden", "旧工作区"],
			]),
			new Set(["hidden"]),
			10,
		);
		expect(
			rows.map((row) => [row.hit.sessionId, row.workspaceName, row.archived]),
		).toEqual([
			["a", "vetta-v2", false],
			["c", "旧工作区", true],
		]);
	});
});
