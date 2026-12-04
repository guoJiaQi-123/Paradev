import type { Pane, Tab, WorkspaceState } from "@superset/panes";

/** More columns than this get too narrow to read a chat in. */
export const MAX_SPLIT_COLUMNS = 6;

/** `a,b,c` from the URL, de-duplicated and capped. */
export function parseSplitIds(raw: unknown): string[] {
	if (typeof raw !== "string") return [];
	return [
		...new Set(
			raw
				.split(",")
				.map((id) => id.trim())
				.filter(Boolean),
		),
	].slice(0, MAX_SPLIT_COLUMNS);
}

/**
 * The chat a session shows when it stands in a side-by-side column: the one
 * on screen in its own view if that is a chat, else the first chat in its
 * open tab, else its first chat anywhere.
 */
export function primaryChatPane<TData>(
	state: Pick<WorkspaceState<TData>, "tabs" | "activeTabId">,
): { tab: Tab<TData>; pane: Pane<TData> } | null {
	const isChat = (pane: Pane<TData> | undefined): pane is Pane<TData> =>
		pane?.kind === "chat-v3";
	const active = state.tabs.find((tab) => tab.id === state.activeTabId);
	const ordered = active
		? [active, ...state.tabs.filter((tab) => tab !== active)]
		: state.tabs;
	for (const [index, tab] of ordered.entries()) {
		const focused = tab.activePaneId ? tab.panes[tab.activePaneId] : undefined;
		if (index === 0 && isChat(focused)) return { tab, pane: focused };
		const first = Object.values(tab.panes).find(isChat);
		if (first) return { tab, pane: first };
	}
	return null;
}
