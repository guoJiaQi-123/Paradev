import { describe, expect, it } from "bun:test";
import { notifyHeading } from "./feishu-notify";

describe("notifyHeading", () => {
	const turn = (since: number) => ({ type: "Start" as const, since });

	it("says when an agent waits or fails", () => {
		expect(notifyHeading(turn(0), "PermissionRequest", 1, 30_000)?.text).toBe(
			"等你批准",
		);
		expect(notifyHeading(undefined, "Failed", 1, 30_000)?.text).toBe(
			"出错停下了",
		);
	});

	it("says a turn finished only when it ran long enough", () => {
		expect(notifyHeading(turn(0), "Stop", 40_000, 30_000)?.text).toBe("跑完了");
		expect(notifyHeading(turn(0), "Stop", 5_000, 30_000)).toBeNull();
		// No turn seen (a restart, or a stop after an approval prompt): quiet.
		expect(notifyHeading(undefined, "Stop", 40_000, 30_000)).toBeNull();
		expect(notifyHeading(turn(0), "Start", 40_000, 30_000)).toBeNull();
	});
});
