import {
	type CreatePaneInput,
	createWorkspaceStore,
	type WorkspaceState,
} from "@superset/panes";
import { rowTab } from "renderer/lib/pane-row-tab";
import { BATTLE_TAB_TITLE } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/ChatSession/providers/TabBroadcastProvider";
import type {
	ChatPaneData,
	PaneViewerData,
	TerminalPaneData,
} from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/types";
import {
	agentPaneClaims,
	claimKeys,
	isClaimed,
} from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/utils/agentPaneClaims";

const EMPTY_STATE: WorkspaceState<PaneViewerData> = {
	version: 1,
	tabs: [],
	activeTabId: null,
};

type AgentLaunchResult =
	| {
			ok: true;
			kind: "terminal";
			sessionId: string;
			label: string;
			chatSessionId?: string;
			chatAgentId?: string;
	  }
	| { ok: false; error: string };

interface AppendArgs {
	existing: WorkspaceState<PaneViewerData> | undefined;
	linked?: readonly (WorkspaceState<PaneViewerData> | undefined)[];
	terminals: Array<{ terminalId: string; label?: string }>;
	agents: AgentLaunchResult[];
}

interface PaneLaunch {
	sessionId: string;
	chatSessionId?: string;
	label?: string;
	pane: CreatePaneInput<PaneViewerData>;
}

function terminalLaunch(terminalId: string, label?: string): PaneLaunch {
	return {
		sessionId: terminalId,
		label,
		pane: {
			kind: "terminal",
			data: { terminalId } satisfies TerminalPaneData,
		},
	};
}

export function appendLaunchesToPaneLayout({
	existing,
	linked = [],
	terminals,
	agents,
}: AppendArgs): WorkspaceState<PaneViewerData> {
	const terminalLabels = new Map(
		terminals.map((entry) => [entry.terminalId, entry.label]),
	);
	// A wait-for-setup chained agent reuses the setup terminal, so its result
	// carries the same session id — it gets one tab with the setup label.
	const agentLaunches = agents.flatMap((entry): PaneLaunch[] => {
		if (!entry.ok) return [];
		if (!entry.chatSessionId) {
			return [
				terminalLaunch(
					entry.sessionId,
					terminalLabels.has(entry.sessionId)
						? terminalLabels.get(entry.sessionId)
						: entry.label,
				),
			];
		}
		if (!entry.chatAgentId) return [];
		return [
			{
				sessionId: entry.sessionId,
				chatSessionId: entry.chatSessionId,
				pane: {
					kind: "chat-v3",
					data: {
						terminalId: entry.sessionId,
						sessionId: entry.chatSessionId,
						agent: { id: entry.chatAgentId },
					} satisfies ChatPaneData,
				},
			},
		];
	});
	const claims = agentPaneClaims([existing, ...linked]);
	const launches = [
		...agentLaunches,
		...terminals.map((entry) => terminalLaunch(entry.terminalId, entry.label)),
	].filter((launch) => {
		const keys = {
			terminalIds: [launch.sessionId],
			sessionIds: [launch.chatSessionId],
		};
		const shown = isClaimed(claims, keys);
		claimKeys(claims, keys);
		return !shown;
	});

	if (launches.length === 0) {
		return existing ?? EMPTY_STATE;
	}

	const store = createWorkspaceStore<PaneViewerData>({
		initialState: existing ?? EMPTY_STATE,
	});

	// Several chats from one create (a model battle) share one tab, side by
	// side, so their answers can be read together.
	const chats = launches.filter((launch) => launch.pane.kind === "chat-v3");
	const grouped = chats.length >= 2 ? new Set(chats) : null;
	let firstTabId: string | null = null;
	if (grouped) {
		const tab = rowTab(
			chats.map((launch) => launch.pane),
			BATTLE_TAB_TITLE,
		);
		store.getState().insertTab({ tab });
		firstTabId = tab.id;
	}
	for (const [index, launch] of launches
		.filter((launch) => !grouped?.has(launch))
		.entries()) {
		store.getState().addTab({
			...(launch.label ? { titleOverride: launch.label } : {}),
			focus: index === 0 && !firstTabId,
			panes: [launch.pane],
		});
		if (!firstTabId) firstTabId = store.getState().activeTabId;
	}
	if (firstTabId) store.getState().setActiveTab(firstTabId);

	const next = store.getState();
	return {
		version: next.version,
		tabs: next.tabs,
		activeTabId: next.activeTabId,
	};
}
