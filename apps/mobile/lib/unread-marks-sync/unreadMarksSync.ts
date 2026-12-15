import { getHostServiceClientByUrl } from "@/lib/host-service/client";
import { useUnreadWorkspacesStore } from "@/screens/(authenticated)/stores/unreadWorkspacesStore";
import { planUnreadSync, type UnreadMark } from "./planUnreadSync";

const RETRY_MS = 60_000;

const hosts = new Map<string, string>();
const applied = new Map<string, number>();
const pending = new Map<string, number>();
const fetching = new Map<string, boolean>();
const retryAt = new Map<string, number>();
const unsent = new Set<string>();
let listening = false;
let pulling = false;

/** Shares manual unread marks through each workspace's host with the desktop. */
export function trackUnreadMarks(
	hostUrl: string,
	workspaceIds: Iterable<string>,
): void {
	for (const workspaceId of workspaceIds) hosts.set(workspaceId, hostUrl);
	listen();
	refresh(hostUrl);
}

function listen(): void {
	if (listening) return;
	listening = true;
	useUnreadWorkspacesStore.subscribe((state, previous) => {
		if (pulling || !useUnreadWorkspacesStore.persist.hasHydrated()) return;
		if (state.manualUnread === previous.manualUnread) return;
		for (const workspaceId of new Set([
			...Object.keys(state.manualUnread),
			...Object.keys(previous.manualUnread),
		])) {
			const unread = workspaceId in state.manualUnread;
			if (unread === workspaceId in previous.manualUnread) continue;
			const hostUrl = hosts.get(workspaceId);
			if (hostUrl) push(hostUrl, workspaceId, unread);
			else unsent.add(workspaceId);
		}
	});
}

function refresh(hostUrl: string): void {
	if (!useUnreadWorkspacesStore.persist.hasHydrated()) return;
	if (fetching.has(hostUrl)) {
		fetching.set(hostUrl, true);
		return;
	}
	if ((retryAt.get(hostUrl) ?? 0) > Date.now()) return;
	fetching.set(hostUrl, false);
	getHostServiceClientByUrl(hostUrl)
		.terminalAgents.listUnreadMarks.query()
		.then((remote) => apply(hostUrl, remote))
		.catch(() => retryAt.set(hostUrl, Date.now() + RETRY_MS))
		.finally(() => {
			const again = fetching.get(hostUrl);
			fetching.delete(hostUrl);
			if (again) refresh(hostUrl);
		});
}

function apply(hostUrl: string, remote: Record<string, UnreadMark>): void {
	const workspaceIds = [...hosts]
		.filter(([, url]) => url === hostUrl)
		.map(([workspaceId]) => workspaceId);
	const store = useUnreadWorkspacesStore.getState();
	const local = store.manualUnread;
	for (const workspaceId of workspaceIds) {
		if (!unsent.delete(workspaceId)) continue;
		push(hostUrl, workspaceId, workspaceId in local);
	}
	const plan = planUnreadSync({
		workspaceIds,
		remote,
		local,
		applied,
		pending,
	});
	pulling = true;
	try {
		for (const mark of plan.pull) {
			applied.set(mark.workspaceId, mark.at);
			if (mark.unread === mark.workspaceId in local) continue;
			if (mark.unread) store.setManualUnread(mark.workspaceId);
			else store.clearManualUnread(mark.workspaceId);
		}
	} finally {
		pulling = false;
	}
	for (const { workspaceId, unread } of plan.push) {
		push(hostUrl, workspaceId, unread);
	}
}

function push(hostUrl: string, workspaceId: string, unread: boolean): void {
	pending.set(workspaceId, (pending.get(workspaceId) ?? 0) + 1);
	getHostServiceClientByUrl(hostUrl)
		.terminalAgents.setUnread.mutate({ workspaceId, unread })
		.then((mark) => {
			applied.set(
				workspaceId,
				Math.max(applied.get(workspaceId) ?? 0, mark.at),
			);
		})
		.catch(() => {})
		.finally(() => {
			const left = (pending.get(workspaceId) ?? 1) - 1;
			if (left > 0) pending.set(workspaceId, left);
			else pending.delete(workspaceId);
		});
}
