import { describe, expect, it } from "bun:test";
import { planUnreadSync } from "./planUnreadSync";

describe("planUnreadSync", () => {
	it("takes newer host marks and sends marks made here", () => {
		const plan = planUnreadSync({
			workspaceIds: ["newer", "changedHere", "onlyHere", "same", "busy"],
			remote: {
				newer: { unread: false, at: 20 },
				changedHere: { unread: false, at: 10 },
				same: { unread: true, at: 10 },
				busy: { unread: false, at: 99 },
			},
			local: { newer: true, changedHere: true, onlyHere: true, same: true },
			applied: new Map([
				["newer", 10],
				["changedHere", 10],
				["same", 10],
			]),
			pending: new Map([["busy", 1]]),
		});
		expect(plan.pull).toEqual([
			{ workspaceId: "newer", unread: false, at: 20 },
		]);
		expect(plan.push).toEqual([
			{ workspaceId: "changedHere", unread: true },
			{ workspaceId: "onlyHere", unread: true },
		]);
	});
});
