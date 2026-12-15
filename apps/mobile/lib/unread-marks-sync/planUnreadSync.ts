export interface UnreadMark {
	unread: boolean;
	at: number;
}

/**
 * Mirror of desktop's planUnreadSync. A newer host mark than this device
 * has seen wins. Otherwise the local mark wins and goes to the host.
 */
export function planUnreadSync({
	workspaceIds,
	remote,
	local,
	applied,
	pending,
}: {
	workspaceIds: Iterable<string>;
	remote: Readonly<Record<string, UnreadMark>>;
	local: Readonly<Record<string, true>>;
	applied: ReadonlyMap<string, number>;
	pending: ReadonlyMap<string, number>;
}): {
	pull: (UnreadMark & { workspaceId: string })[];
	push: { workspaceId: string; unread: boolean }[];
} {
	const pull: (UnreadMark & { workspaceId: string })[] = [];
	const push: { workspaceId: string; unread: boolean }[] = [];
	for (const workspaceId of workspaceIds) {
		if (pending.has(workspaceId)) continue;
		const mark = remote[workspaceId];
		const mine = workspaceId in local;
		if (mark && mark.at > (applied.get(workspaceId) ?? 0)) {
			pull.push({ workspaceId, ...mark });
		} else if (mark ? mark.unread !== mine : mine) {
			push.push({ workspaceId, unread: mine });
		}
	}
	return { pull, push };
}
