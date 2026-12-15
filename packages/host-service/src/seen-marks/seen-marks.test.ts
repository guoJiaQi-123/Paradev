import { describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SeenMarks } from "./seen-marks";

const file = () =>
	join(mkdtempSync(join(tmpdir(), "seen-marks-")), "seen-marks.json");

describe("SeenMarks", () => {
	it("keeps the newest mark, caps it at the host clock, and survives a restart", () => {
		const path = file();
		const marks = new SeenMarks(path, () => 1_000);
		expect(marks.mark([{ terminalId: "t1", at: 500 }])).toBe(true);
		expect(marks.mark([{ terminalId: "t1", at: 400 }])).toBe(false);
		expect(marks.mark([{ terminalId: "t2", at: 9_999 }])).toBe(true);
		expect(
			marks.withSeenAt([{ terminalId: "t1" }, { terminalId: "t3" }]),
		).toEqual([
			{ terminalId: "t1", seenAt: 500 },
			{ terminalId: "t3", seenAt: null },
		]);
		marks.flush();
		expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual({
			t1: 500,
			t2: 1_000,
		});
		expect(new SeenMarks(path).get("t2")).toBe(1_000);
	});
});
