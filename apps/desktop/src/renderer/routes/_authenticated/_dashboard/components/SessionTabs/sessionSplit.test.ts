import { describe, expect, test } from "bun:test";
import type { Pane, Tab } from "@superset/panes";
import { parseSplitIds, primaryChatPane } from "./sessionSplit";

const pane = (id: string, kind: string): Pane<unknown> => ({
	id,
	kind,
	data: {},
});
const tab = (
	id: string,
	panes: Pane<unknown>[],
	activePaneId?: string,
): Tab<unknown> => ({
	id,
	createdAt: 0,
	activePaneId: activePaneId ?? panes[0]?.id ?? null,
	layout: { type: "pane", paneId: panes[0]?.id ?? "" },
	panes: Object.fromEntries(panes.map((p) => [p.id, p])),
});

describe("session split", () => {
	test("ids: trimmed, de-duplicated, capped at six", () => {
		expect(parseSplitIds(" a, b,,a ,c")).toEqual(["a", "b", "c"]);
		expect(parseSplitIds(undefined)).toEqual([]);
		expect(parseSplitIds("1,2,3,4,5,6,7,8")).toHaveLength(6);
	});

	test("prefers the chat on screen, then the open tab's, then any", () => {
		const terminal = tab("t1", [pane("term", "terminal")]);
		const twoChats = tab(
			"t2",
			[pane("c1", "chat-v3"), pane("c2", "chat-v3")],
			"c2",
		);
		expect(
			primaryChatPane({ tabs: [terminal, twoChats], activeTabId: "t2" })?.pane
				.id,
		).toBe("c2");
		const mixed = tab(
			"t3",
			[pane("file", "file"), pane("c3", "chat-v3")],
			"file",
		);
		expect(primaryChatPane({ tabs: [mixed], activeTabId: "t3" })?.pane.id).toBe(
			"c3",
		);
		expect(
			primaryChatPane({ tabs: [terminal, twoChats], activeTabId: "t1" })?.pane
				.id,
		).toBe("c1");
		expect(primaryChatPane({ tabs: [terminal], activeTabId: "t1" })).toBeNull();
	});
});
