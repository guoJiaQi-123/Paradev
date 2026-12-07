import { describe, expect, it } from "bun:test";
import { clipMarkdown, escapeCardMarkup, notifyHeading } from "./feishu-notify";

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
