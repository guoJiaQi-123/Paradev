import {
	activeMembers,
	type Room,
	type RoomMember,
	topicTitle,
} from "@superset/host-service/discussion-rooms";
import { createWorkspaceStore, type WorkspaceState } from "@superset/panes";
import { useNavigate } from "@tanstack/react-router";
import { rowTab } from "renderer/lib/pane-row-tab";
import { navigateToWorkspace } from "renderer/routes/_authenticated/_dashboard/utils/workspace-navigation";
import type {
	ChatPaneData,
	PaneViewerData,
} from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/types";
import { useCollections } from "renderer/routes/_authenticated/providers/CollectionsProvider";

const EMPTY: WorkspaceState<PaneViewerData> = {
	version: 1,
	tabs: [],
	activeTabId: null,
};

const sessionOf = (pane: { kind: string; data: unknown }) =>
	pane.kind === "chat-v3" ? (pane.data as ChatPaneData).sessionId : null;

/**
 * The layout with one tab holding every participant's chat side by side.
 * A tab already showing any of them is reused, with missing ones added.
 */
export function withRoomTab(
	layout: WorkspaceState<PaneViewerData> | undefined,
	room: Pick<Room, "topic">,
	members: readonly Pick<RoomMember, "sessionId" | "agentId" | "nickname">[],
): WorkspaceState<PaneViewerData> {
	const store = createWorkspaceStore<PaneViewerData>({
		initialState: layout ?? EMPTY,
	});
	const ids = new Set(members.map((m) => m.sessionId));
	const pane = (m: (typeof members)[number]) => ({
		kind: "chat-v3" as const,
		data: {
			terminalId: crypto.randomUUID(),
			sessionId: m.sessionId,
			agent: { id: m.agentId },
			chatTitle: m.nickname,
		} satisfies ChatPaneData,
	});
	const existing = store
		.getState()
		.tabs.find((tab) =>
			Object.values(tab.panes).some((p) => ids.has(sessionOf(p))),
		);
	if (existing) {
		const shown = new Set(Object.values(existing.panes).map(sessionOf));
		let at = Object.keys(existing.panes).at(-1);
		for (const m of members) {
			if (shown.has(m.sessionId) || !at) continue;
			store.getState().splitPane({
				tabId: existing.id,
				paneId: at,
				position: "right",
				newPane: pane(m),
				selectNewPane: true,
			});
			at = store.getState().getTab(existing.id)?.activePaneId ?? at;
		}
		store.getState().setActiveTab(existing.id);
	} else {
		const tab = rowTab(members.map(pane), `讨论：${topicTitle(room.topic)}`);
		store.getState().insertTab({ tab });
		store.getState().setActiveTab(tab.id);
	}
	const next = store.getState();
	return {
		version: next.version,
		tabs: next.tabs,
		activeTabId: next.activeTabId,
	};
}

/**
 * Opens a room's participants as one tab in its workspace, side by side, and
 * lands on `memberId`'s chat (the first participant's by default).
 */
export function useOpenRoomChats() {
	const collections = useCollections();
	const navigate = useNavigate();
	return (room: Room, memberId?: string) => {
		const members = activeMembers(room).filter(
			(m): m is RoomMember & { sessionId: string } => m.sessionId !== null,
		);
		const target = members.find((m) => m.id === memberId) ?? members[0];
		if (!target) throw new Error("参与者还没开始发言，开始讨论后就能打开");
		const local = collections.workspaceLocalState.get(room.workspaceId);
		if (local)
			collections.workspaceLocalState.update(room.workspaceId, (draft) => {
				draft.paneLayout = withRoomTab(
					local.paneLayout as WorkspaceState<PaneViewerData> | undefined,
					room,
					members,
				);
			});
		return navigateToWorkspace(room.workspaceId, navigate, {
			search: {
				sessionId: target.sessionId,
				focusRequestId: crypto.randomUUID(),
			},
		});
	};
}
