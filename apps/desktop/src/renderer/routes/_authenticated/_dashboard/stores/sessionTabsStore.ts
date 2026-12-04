import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Old tabs drop off past this; a strip wider than the window is no use. */
const MAX_TABS = 24;

/** Appends ids not already open, oldest dropping off past the cap. */
export function withTabs(ids: string[], add: string[]): string[] {
	const next = [...ids];
	for (const id of add) if (!next.includes(id)) next.push(id);
	return next.slice(-MAX_TABS);
}

/** Removes a tab; `next` is the neighbour to show if it was the one on screen. */
export function withoutTab(
	ids: string[],
	id: string,
): { ids: string[]; next: string | null } {
	const index = ids.indexOf(id);
	if (index === -1) return { ids, next: null };
	const rest = ids.filter((tab) => tab !== id);
	return { ids: rest, next: rest[Math.min(index, rest.length - 1)] ?? null };
}

interface SessionTabsState {
	/** Workspace ids, in tab order. Empty means the strip is off. */
	ids: string[];
	open: (ids: string[]) => void;
	close: (id: string) => string | null;
	closeOthers: (id: string) => void;
	closeAll: () => void;
}

/** Sessions open as tabs in the title bar, browser style. */
export const useSessionTabsStore = create<SessionTabsState>()(
	persist(
		(set, get) => ({
			ids: [],
			open: (ids) => set({ ids: withTabs(get().ids, ids) }),
			close: (id) => {
				const { ids, next } = withoutTab(get().ids, id);
				set({ ids });
				return next;
			},
			closeOthers: (id) => set({ ids: [id] }),
			closeAll: () => set({ ids: [] }),
		}),
		{ name: "paradev-session-tabs", version: 1 },
	),
);
