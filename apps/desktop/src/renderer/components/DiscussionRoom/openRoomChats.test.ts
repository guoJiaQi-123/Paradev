import { expect, test } from "bun:test";
import { withRoomTab } from "./openRoomChats";

const member = (n: number) => ({
	sessionId: `s${n}`,
	agentId: "cfg",
	nickname: `m${n}`,
});
const sessionsIn = (tab: { panes: Record<string, { data: unknown }> }) =>
	Object.values(tab.panes)
		.map((p) => (p.data as { sessionId: string }).sessionId)
		.sort();

test("a room's chats open as one side-by-side tab, reused next time", () => {
	const room = { topic: "去重口径\n背景……" };
	const first = withRoomTab(undefined, room, [member(1), member(2), member(3)]);
	expect(first.tabs).toHaveLength(1);
	const tab = first.tabs[0];
	expect(tab?.titleOverride).toBe("讨论：去重口径");
	expect(tab && sessionsIn(tab)).toEqual(["s1", "s2", "s3"]);
	expect(tab?.layout.type).toBe("split");

	const again = withRoomTab(first, room, [member(1), member(2), member(3)]);
	expect(again.tabs).toHaveLength(1);

	// A participant who joined later is added to the same tab.
	const grown = withRoomTab(first, room, [
		member(1),
		member(2),
		member(3),
		member(4),
	]);
	expect(grown.tabs).toHaveLength(1);
	expect(grown.tabs[0] && sessionsIn(grown.tabs[0])).toEqual([
		"s1",
		"s2",
		"s3",
		"s4",
	]);
	expect(grown.activeTabId).toBe(tab?.id ?? null);
});
