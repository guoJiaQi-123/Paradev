import { describe, expect, test } from "bun:test";
import { battleTag, contenderName, duplicateOf } from "./arenaLogic";

describe("model arena", () => {
	const at = new Date(2026, 11, 4, 9, 5);

	test("battle tag: stamp plus the first prompt line, valid as a tag", () => {
		expect(battleTag("\n  Fix the Login bug\nmore", at)).toBe(
			"对战 12-04 09:05 · fix the login bug",
		);
		expect(battleTag("   ", at)).toBe("对战 12-04 09:05");
		const long = battleTag("x".repeat(200), at);
		expect(long.length).toBeLessThanOrEqual(64);
		expect(battleTag("a\tb", at)).toBe("对战 12-04 09:05 · a b");
	});

	test("duplicates point at the first identical contender", () => {
		const list = [
			{ agentId: "claude", modelId: "opus" },
			{ agentId: "claude", modelId: "sonnet" },
			{ agentId: "claude", modelId: "opus" },
			{ agentId: "codex", modelId: null },
		];
		expect(duplicateOf(list, 0)).toBeNull();
		expect(duplicateOf(list, 1)).toBeNull();
		expect(duplicateOf(list, 2)).toBe(0);
		expect(duplicateOf(list, 3)).toBeNull();
	});

	test("names read agent then model", () => {
		expect(contenderName("Claude", "Opus 4.7")).toBe("Claude · Opus 4.7");
		expect(contenderName("Codex", null)).toBe("Codex");
	});
});
