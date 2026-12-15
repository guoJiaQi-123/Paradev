import { describe, expect, it } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ChatMarks } from "./chat-marks";
import { buildChatOverview, promptPreview } from "./chat-overview";

const row = (
	sessionId: string,
	over: Partial<Parameters<typeof buildChatOverview>[0][number]> = {},
) => ({
	sessionId,
	harness: "claude-acp",
	harnessSessionId: null,
	title: null,
	updatedAt: 1,
	closedAt: 5,
	live: false,
	terminalId: null,
	...over,
});

describe("ChatMarks", () => {
	it("archives, unpins on archive, and survives a restart", () => {
		const path = join(mkdtempSync(join(tmpdir(), "chat-marks-")), "m.json");
		const marks = new ChatMarks(path, () => 7);
		expect(marks.set(["a"], { pinned: true })).toBe(true);
		expect(marks.set(["a"], { pinned: true })).toBe(false);
		expect(marks.set(["a", "b"], { archived: true })).toBe(true);
		expect(marks.get("a")).toEqual({ archivedAt: 7 });
		marks.set(["b"], { archived: false });
		marks.flush();
		const reloaded = new ChatMarks(path);
		expect(reloaded.get("a")).toEqual({ archivedAt: 7 });
		expect(reloaded.get("b")).toBeUndefined();
	});
});

describe("buildChatOverview", () => {
	it("folds a reopened chat into one entry and carries its marks", () => {
		const entries = buildChatOverview(
			[
				row("new", { harnessSessionId: "h1", updatedAt: 30, live: true }),
				row("old", { harnessSessionId: "h1", updatedAt: 20, title: "Bench" }),
				row("empty", { updatedAt: 10 }),
			],
			new Map([["old", "first question"]]),
			(key) => (key === "claude-acp:h1" ? { pinnedAt: 3 } : undefined),
		);
		expect(entries).toEqual([
			{
				key: "claude-acp:h1",
				sessionId: "new",
				harness: "claude-acp",
				harnessSessionId: "h1",
				title: "Bench",
				preview: "first question",
				hasMessages: true,
				updatedAt: 30,
				closedAt: null,
				live: true,
				terminalId: null,
				archivedAt: null,
				pinnedAt: 3,
			},
			expect.objectContaining({
				key: "claude-acp:empty",
				hasMessages: false,
				closedAt: 5,
			}),
		]);
	});

	it("previews a handed-off chat by the question it carried", () => {
		expect(
			promptPreview(
				"Continue the work from a previous Claude chat.\n\nRules.\n\n```chat-session-context\nUser: 找回关闭的会话\n\nAssistant: ok\n```",
			),
		).toBe("找回关闭的会话");
		expect(promptPreview("  hello\n  world ")).toBe("hello world");
	});
});
