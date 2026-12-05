/**
 * One pass of keeping the sidebar's 已归档 (local `isHidden` rows) and the
 * devbox's shared archive (which the phone writes too) in step. Each side's
 * change since the last pass is applied to the other, so neither overwrites
 * the other wholesale. With no previous pass both start empty: what is
 * archived on either side ends up archived on both.
 */
export interface ArchiveSnapshot {
	local: string[];
	server: string[];
}

export interface ArchiveSyncPlan {
	/** Archived here since last time: tell the devbox. */
	archive: string[];
	/** Brought back here since last time: tell the devbox. */
	restore: string[];
	/** Archived elsewhere since last time: hide in the sidebar. */
	hide: string[];
	/** Brought back elsewhere since last time: show in the sidebar. */
	show: string[];
	next: ArchiveSnapshot;
}

export function planArchiveSync({
	local,
	server,
	known,
	previous,
}: {
	/** Hidden in this sidebar. */
	local: ReadonlySet<string>;
	server: ReadonlySet<string>;
	/** Workspaces this desktop can place in its sidebar right now. */
	known: ReadonlySet<string>;
	previous: ArchiveSnapshot | null;
}): ArchiveSyncPlan {
	const prevLocal = new Set(previous?.local ?? []);
	const prevServer = new Set(previous?.server ?? []);
	const archive = [...local].filter(
		(id) => !prevLocal.has(id) && !server.has(id),
	);
	const restore = [...prevLocal].filter(
		(id) => !local.has(id) && server.has(id),
	);
	const hide = [...server].filter(
		(id) => !prevServer.has(id) && !local.has(id) && known.has(id),
	);
	const show = [...prevServer].filter((id) => !server.has(id) && local.has(id));

	const nextLocal = new Set([...local, ...hide]);
	for (const id of show) nextLocal.delete(id);
	const nextServer = new Set([...server, ...archive]);
	for (const id of restore) nextServer.delete(id);
	// An archive we could not place yet (its host is offline) is left out of
	// the snapshot, so the next pass tries it again.
	for (const id of nextServer) {
		if (!nextLocal.has(id) && !known.has(id) && !prevServer.has(id)) {
			nextServer.delete(id);
		}
	}
	return {
		archive,
		restore,
		hide,
		show,
		next: { local: [...nextLocal], server: [...nextServer] },
	};
}
