import { presetForAcpHarness } from "@superset/chat/core";
import type { WorkspaceStore } from "@superset/panes";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { StoreApi } from "zustand/vanilla";
import type { ChatPaneData, PaneViewerData } from "../../../../types";
import type { ChatEntry } from "../../utils/groupChats";

type PaneStore = StoreApi<WorkspaceStore<PaneViewerData>>;

export interface OpenChatPane {
	store: PaneStore;
	tabId: string;
	paneId: string;
}

/** Matches a chat to its tab the way focusChatSession does. */
export function findChatPane(
	stores: readonly PaneStore[],
	entry: Pick<ChatEntry, "sessionId" | "harness" | "harnessSessionId">,
): OpenChatPane | null {
	const presetId = presetForAcpHarness(entry.harness);
	for (const store of stores) {
		for (const tab of store.getState().tabs) {
			for (const pane of Object.values(tab.panes)) {
				if (pane.kind !== "chat-v3") continue;
				const data = pane.data as ChatPaneData;
				if (
					data.sessionId === entry.sessionId ||
					(entry.harnessSessionId !== null &&
						data.agent?.id === presetId &&
						data.agent?.sessionId === entry.harnessSessionId)
				)
					return { store, tabId: tab.id, paneId: pane.id };
			}
		}
	}
	return null;
}

/** Re-renders when a chat tab opens or closes in any of the stores. */
export function useOpenChatTabs(stores: readonly PaneStore[]) {
	const subscribe = useCallback(
		(onChange: () => void) => {
			const unsubscribes = stores.map((store) => store.subscribe(onChange));
			return () => {
				for (const unsubscribe of unsubscribes) unsubscribe();
			};
		},
		[stores],
	);
	const getSnapshot = useCallback(() => {
		const ids: string[] = [];
		for (const store of stores) {
			for (const tab of store.getState().tabs) {
				for (const pane of Object.values(tab.panes)) {
					if (pane.kind !== "chat-v3") continue;
					const data = pane.data as ChatPaneData;
					ids.push(
						`${data.sessionId}|${data.agent?.id}|${data.agent?.sessionId}`,
					);
				}
			}
		}
		return ids.join(",");
	}, [stores]);
	const fingerprint = useSyncExternalStore(subscribe, getSnapshot);
	return useMemo(() => {
		void fingerprint;
		return {
			isOpen: (entry: ChatEntry) => findChatPane(stores, entry) !== null,
			find: (entry: ChatEntry) => findChatPane(stores, entry),
		};
	}, [stores, fingerprint]);
}
