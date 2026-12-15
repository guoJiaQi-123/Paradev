import { describe, expect, it } from "bun:test";
import { type ShelfChat, shelfChats } from "./shelfChats";

const chat = (key: string, over: Partial<ShelfChat> = {}): ShelfChat => ({
	key,
	sessionId: key,
	harness: "claude-acp",
	harnessSessionId: null,
	title: key,
	preview: null,
	hasMessages: true,
	updatedAt: 1,
	archivedAt: null,
	pinnedAt: null,
	...over,
});

describe("shelfChats", () => {
	it("leaves open chats to the tab rows and sorts the rest", () => {
		const groups = shelfChats(
			[
				chat("open"),
				chat("resumed", { harnessSessionId: "h1" }),
				chat("pinned", { pinnedAt: 1 }),
				chat("closed"),
				chat("archived", { archivedAt: 1, pinnedAt: 1 }),
				chat("empty", { hasMessages: false }),
			],
			[
				{ terminalId: "open" },
				{ terminalId: "new-id", harnessSessionId: "h1" },
			],
		);
		expect(groups.pinned.map((entry) => entry.key)).toEqual(["pinned"]);
		expect(groups.closed.map((entry) => entry.key)).toEqual(["closed"]);
		expect(groups.archived.map((entry) => entry.key)).toEqual(["archived"]);
		expect(groups.hiddenEmpty).toBe(1);
	});
});
