import { describe, expect, it } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UnreadMarks } from "./unread-marks";

describe("UnreadMarks", () => {
	it("keeps the last mark, moves time forward, and survives a restart", () => {
		const path = join(mkdtempSync(join(tmpdir(), "unread-marks-")), "u.json");
		let now = 1_000;
		const marks = new UnreadMarks(path, () => now);
		expect(marks.set("w1", true)).toEqual({
			mark: { unread: true, at: 1_000 },
			changed: true,
		});
		expect(marks.set("w1", true).changed).toBe(false);
		expect(marks.set("w1", false).mark).toEqual({ unread: false, at: 1_001 });
		now = 5_000;
		marks.set("w2", true);
		marks.flush();
		expect(new UnreadMarks(path).list()).toEqual({
			w1: { unread: false, at: 1_001 },
			w2: { unread: true, at: 5_000 },
		});
	});
});
