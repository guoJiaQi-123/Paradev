import { describe, expect, it } from "bun:test";
import { type ChatEntry, groupChats } from "./groupChats";

const entry = (key: string, over: Partial<ChatEntry> = {}): ChatEntry => ({
	key,
	sessionId: key,
	harness: "claude-acp",
	harnessSessionId: null,
	title: key,
	preview: null,
	hasMessages: true,
	updatedAt: 1,
	live: false,
	terminalId: null,
	archivedAt: null,
	pinnedAt: null,
	...over,
});

describe("groupChats", () => {
	it("sorts chats into pinned, open, closed and archived, and hides empty ones", () => {
		const groups = groupChats(
			[
				entry("pinned", { pinnedAt: 1 }),
				entry("open"),
				entry("openArchived", { archivedAt: 1 }),
				entry("closed"),
				entry("archived", { archivedAt: 1 }),
				entry("empty", { hasMessages: false }),
				entry("codex", { harness: "codex-acp" }),
			],
			{
				isOpen: (chat) => chat.key.startsWith("open"),
				harness: "claude-acp",
			},
		);
		expect(groups.pinned.map((chat) => chat.key)).toEqual(["pinned"]);
		expect(groups.open.map((chat) => chat.key)).toEqual([
			"open",
			"openArchived",
		]);
		expect(groups.closed.map((chat) => chat.key)).toEqual(["closed"]);
		expect(groups.archived.map((chat) => chat.key)).toEqual(["archived"]);
		expect(groups.hiddenEmpty).toBe(1);
	});

	it("finds a chat by its first message", () => {
		const groups = groupChats(
			[entry("a", { title: null, preview: "Trae 未归档流量" }), entry("b")],
			{ isOpen: () => false, query: "trae" },
		);
		expect(groups.closed.map((chat) => chat.key)).toEqual(["a"]);
	});
});
