import { describe, expect, it } from "bun:test";
import { isSameGoal, linkWorkspace, unlinkWorkspace } from "./links";

const goal = { title: "看 case", status: "todo" };

describe("goal links", () => {
	it("adds and removes a workspace, counting the old single link", () => {
		const old = { ...goal, workspaceId: "a", workspaceName: "旧" };
		const linked = linkWorkspace({ id: "b", name: "新" })(old);
		expect(linked.workspaces?.map(({ id }) => id)).toEqual(["a", "b"]);
		expect(linkWorkspace({ id: "a", name: "旧" })(old)).toBe(old);

		const left = unlinkWorkspace("a")(linked);
		expect(left).toMatchObject({
			workspaces: [{ id: "b", name: "新" }],
			workspaceId: "b",
		});
		expect(unlinkWorkspace("b")(left).workspaceId).toBeNull();
	});

	it("knows a goal's copies by title or repeat rule, never a dropped one", () => {
		expect(isSameGoal(goal, { ...goal, title: " 看 Case " })).toBe(true);
		expect(
			isSameGoal(
				{ ...goal, recurringId: "r" },
				{ ...goal, title: "改过名", recurringId: "r" },
			),
		).toBe(true);
		expect(isSameGoal(goal, { ...goal, title: "难度标签" })).toBe(false);
		expect(isSameGoal(goal, { ...goal, status: "dropped" })).toBe(false);
	});
});
