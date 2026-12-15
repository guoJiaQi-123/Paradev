import { getHostServiceClientByUrl } from "renderer/lib/host-service-client";
import { trackUnreadMarks } from "renderer/lib/unreadMarksSync";
import { useNotificationStore } from "renderer/stores/notifications";

interface SeenBinding {
	terminalId: string;
	/** Absent on a host that does not keep seen marks. */
	seenAt?: number | null;
}

interface SeenMark {
	terminalId: string;
	at: number;
}

export function planSeenSync({
	bindings,
	local,
	sent,
	canPush,
}: {
	bindings: readonly SeenBinding[];
	local: Readonly<Record<string, number>>;
	sent: ReadonlyMap<string, number>;
	canPush: boolean;
}): { pull: SeenMark[]; push: SeenMark[] } {
	const pull: SeenMark[] = [];
	const push: SeenMark[] = [];
	for (const { terminalId, seenAt } of bindings) {
		if (seenAt === undefined) continue;
		const remote = seenAt ?? 0;
		const mine = local[terminalId] ?? 0;
		if (remote > mine) pull.push({ terminalId, at: remote });
		else if (canPush && mine > remote && (sent.get(terminalId) ?? 0) < mine)
			push.push({ terminalId, at: mine });
	}
	return { pull, push };
}

const reported = new Map<
	string,
	{ hostUrl: string; bindings: readonly SeenBinding[] }
>();
const sent = new Map<string, number>();
let listening = false;
let pulling = false;

/**
 * Shares seen marks through the workspace's host, so a session read on
 * this desktop stops waiting for review on the phone, and the other way.
 * Pushes only while the window has focus: a pane open in an unattended
 * window is not read.
 */
export function syncSeenMarks<T extends SeenBinding>(
	workspaceId: string,
	hostUrl: string,
	bindings: T[],
): T[] {
	reported.set(workspaceId, { hostUrl, bindings });
	trackUnreadMarks(workspaceId, hostUrl);
	listen();
	syncWorkspace(workspaceId);
	return bindings;
}

function listen(): void {
	if (listening) return;
	listening = true;
	useNotificationStore.subscribe((state, previous) => {
		if (!pulling && state.terminalSeenAt !== previous.terminalSeenAt) syncAll();
	});
	window.addEventListener("focus", syncAll);
}

function syncAll(): void {
	for (const workspaceId of reported.keys()) syncWorkspace(workspaceId);
}

function syncWorkspace(workspaceId: string): void {
	const entry = reported.get(workspaceId);
	if (!entry) return;
	const store = useNotificationStore.getState();
	const { pull, push } = planSeenSync({
		bindings: entry.bindings,
		local: store.terminalSeenAt,
		sent,
		canPush: document.hasFocus(),
	});
	pulling = true;
	try {
		for (const mark of pull) store.markTerminalSeen(mark.terminalId, mark.at);
	} finally {
		pulling = false;
	}
	if (push.length === 0) return;
	for (const mark of push) sent.set(mark.terminalId, mark.at);
	getHostServiceClientByUrl(entry.hostUrl)
		.terminalAgents.markSeen.mutate({ workspaceId, marks: push })
		.catch(() => {
			for (const mark of push) {
				if (sent.get(mark.terminalId) === mark.at) sent.delete(mark.terminalId);
			}
		});
}
