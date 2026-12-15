import { describe, expect, it } from "bun:test";
import { planSeenSync } from "./seenMarksSync";

describe("planSeenSync", () => {
	const bindings = [
		{ terminalId: "read-on-phone", seenAt: 200 },
		{ terminalId: "read-here", seenAt: 100 },
		{ terminalId: "already-sent", seenAt: null },
		{ terminalId: "old-host" },
	];
	const local = {
		"read-on-phone": 150,
		"read-here": 300,
		"already-sent": 50,
		"old-host": 999,
	};

	it("pulls newer host marks and pushes newer local ones once", () => {
		expect(
			planSeenSync({
				bindings,
				local,
				sent: new Map([["already-sent", 50]]),
				canPush: true,
			}),
		).toEqual({
			pull: [{ terminalId: "read-on-phone", at: 200 }],
			push: [{ terminalId: "read-here", at: 300 }],
		});
	});

	it("does not push from a window without focus", () => {
		expect(
			planSeenSync({ bindings, local, sent: new Map(), canPush: false }).push,
		).toEqual([]);
	});
});
