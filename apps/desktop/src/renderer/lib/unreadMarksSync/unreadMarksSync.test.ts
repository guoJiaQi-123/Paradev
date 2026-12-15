import { describe, expect, it } from "bun:test";
import { planUnreadSync } from "./unreadMarksSync";

describe("planUnreadSync", () => {
	it("takes newer host marks and sends marks made here", () => {
		const plan = planUnreadSync({
			workspaceIds: ["newer", "changedHere", "onlyHere", "same", "busy"],
			remote: {
				newer: { unread: true, at: 20 },
				changedHere: { unread: true, at: 10 },
				same: { unread: false, at: 10 },
				busy: { unread: true, at: 99 },
			},
			local: { onlyHere: true, busy: true },
			applied: new Map([
				["newer", 10],
				["changedHere", 10],
				["same", 10],
			]),
			pending: new Map([["busy", 1]]),
		});
		expect(plan.pull).toEqual([{ workspaceId: "newer", unread: true, at: 20 }]);
		expect(plan.push).toEqual([
			{ workspaceId: "changedHere", unread: false },
			{ workspaceId: "onlyHere", unread: true },
		]);
	});
});
