import { describe, expect, it } from "bun:test";
import {
	clipMarkdown,
	escapeCardMarkup,
	nextLifecycleState,
	notifyHeading,
} from "./feishu-notify";

describe("clipMarkdown", () => {
	it("cuts on a line boundary, never inside a table row", () => {
		const table = "| a | b |\n|---|---|\n| **x** | `y` |\n| z | w |";
		expect(clipMarkdown(table, 100)).toBe(table);
		expect(clipMarkdown(table, 30)).toBe("| a | b |\n|---|---|\n…");
	});

	it("closes a code block the cut left open", () => {
		expect(clipMarkdown("```ts\nconst a = 1;\nconst b = 2;\n```", 22)).toBe(
			"```ts\nconst a = 1;\n```\n…",
		);
	});
});

describe("escapeCardMarkup", () => {
	it("stops agent text from @-ing everyone, but leaves code alone", () => {
		expect(escapeCardMarkup("hi <at id=all></at> `a<b` ok")).toBe(
			"hi &#60;at id=all>&#60;/at> `a<b` ok",
		);
		expect(escapeCardMarkup("```\n<div>\n```")).toBe("```\n<div>\n```");
	});
});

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

	it("stays quiet while the agent left background work running", () => {
		// A monitor or subagent still running means the turn is not the end of
		// the work: the agent speaks again when it reports.
		expect(notifyHeading(turn(0), "Stop", 40_000, 30_000, 1)).toBeNull();
		expect(notifyHeading(turn(0), "Stop", 40_000, 30_000, 0)?.text).toBe(
			"跑完了",
		);
		// Waiting and failing still interrupt, whatever is running.
		expect(
			notifyHeading(turn(0), "PermissionRequest", 1, 30_000, 2)?.text,
		).toBe("等你批准");
		expect(notifyHeading(turn(0), "Failed", 1, 30_000, 2)?.text).toBe(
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

describe("nextLifecycleState", () => {
	it("keeps the work's start when the agent picks it up again", () => {
		const s = 1_000_000;
		const start = nextLifecycleState(undefined, "Start", s, 0);
		// A monitor ended mid-turn: the turn stops with nothing running and the
		// agent starts again 4 s later to read the result.
		const stop = nextLifecycleState(start, "Stop", s + 39_000, 0);
		const again = nextLifecycleState(stop, "Start", s + 43_000, 0);
		expect(again.since).toBe(s);
		// It armed a new monitor; that one reports an hour later.
		const waiting = nextLifecycleState(again, "Stop", s + 70_000, 1);
		const report = nextLifecycleState(waiting, "Start", s + 3_600_000, 0);
		expect(report.since).toBe(s);
		// A new prompt long after the work ended is new work.
		const done = nextLifecycleState(report, "Stop", s + 3_610_000, 0);
		expect(nextLifecycleState(done, "Start", s + 3_700_000, 0).since).toBe(
			s + 3_700_000,
		);
	});
});
