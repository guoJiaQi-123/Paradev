export interface ShelfChat {
	key: string;
	sessionId: string;
	harness: string;
	harnessSessionId: string | null;
	title: string | null;
	preview: string | null;
	hasMessages: boolean;
	updatedAt: number;
	archivedAt: number | null;
	pinnedAt: number | null;
}

export interface ShelfGroups {
	pinned: ShelfChat[];
	closed: ShelfChat[];
	archived: ShelfChat[];
	hiddenEmpty: number;
}

/**
 * Mirror of desktop's groupChats for the chats without a tab: the open ones
 * are the sheet's reorderable rows already.
 */
export function shelfChats(
	entries: readonly ShelfChat[],
	open: readonly { terminalId: string; harnessSessionId?: string | null }[],
): ShelfGroups {
	const openIds = new Set(open.map((row) => row.terminalId));
	const openHarnessIds = new Set(
		open.flatMap((row) => (row.harnessSessionId ? [row.harnessSessionId] : [])),
	);
	const groups: ShelfGroups = {
		pinned: [],
		closed: [],
		archived: [],
		hiddenEmpty: 0,
	};
	for (const entry of entries) {
		if (
			openIds.has(entry.sessionId) ||
			(entry.harnessSessionId !== null &&
				openHarnessIds.has(entry.harnessSessionId))
		)
			continue;
		if (!entry.hasMessages) groups.hiddenEmpty += 1;
		else if (entry.archivedAt !== null) groups.archived.push(entry);
		else if (entry.pinnedAt !== null) groups.pinned.push(entry);
		else groups.closed.push(entry);
	}
	return groups;
}
