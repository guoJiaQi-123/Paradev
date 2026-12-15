export interface ChatEntry {
	key: string;
	sessionId: string;
	harness: string;
	harnessSessionId: string | null;
	title: string | null;
	preview: string | null;
	hasMessages: boolean;
	updatedAt: number;
	live: boolean;
	terminalId: string | null;
	archivedAt: number | null;
	pinnedAt: number | null;
}

export interface ChatGroups {
	pinned: ChatEntry[];
	open: ChatEntry[];
	closed: ChatEntry[];
	archived: ChatEntry[];
	/** Closed chats nobody wrote in: left out of every group. */
	hiddenEmpty: number;
}

/** A chat with a tab is open even when archived; a closed one without messages is noise. */
export function groupChats(
	entries: readonly ChatEntry[],
	{
		isOpen,
		query = "",
		harness = null,
	}: {
		isOpen: (entry: ChatEntry) => boolean;
		query?: string;
		harness?: string | null;
	},
): ChatGroups {
	const needle = query.trim().toLowerCase();
	const groups: ChatGroups = {
		pinned: [],
		open: [],
		closed: [],
		archived: [],
		hiddenEmpty: 0,
	};
	for (const entry of entries) {
		if (harness && entry.harness !== harness) continue;
		if (
			needle &&
			!`${entry.title ?? ""} ${entry.preview ?? ""}`
				.toLowerCase()
				.includes(needle)
		)
			continue;
		const open = isOpen(entry);
		if (!open && !entry.hasMessages) groups.hiddenEmpty += 1;
		else if (!open && entry.archivedAt !== null) groups.archived.push(entry);
		else if (entry.pinnedAt !== null) groups.pinned.push(entry);
		else if (open) groups.open.push(entry);
		else groups.closed.push(entry);
	}
	return groups;
}

export function chatDisplayTitle(entry: ChatEntry): string | null {
	return entry.title || entry.preview || null;
}
