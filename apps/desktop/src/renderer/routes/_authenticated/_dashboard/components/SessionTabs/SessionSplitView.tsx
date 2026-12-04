import {
	createWorkspaceStore,
	type PaneRegistry,
	type RendererContext,
	Workspace,
} from "@superset/panes";
import { Button } from "@superset/ui/button";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useEffect, useMemo } from "react";
import { LuMaximize2 } from "react-icons/lu";
import { rowTab } from "renderer/lib/pane-row-tab";
import { navigateToWorkspace } from "renderer/routes/_authenticated/_dashboard/utils/workspace-navigation";
import { ChatPane } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/ChatPane";
import { openFilePaneInStore } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/useWorkspaceFileNavigation/utils/openFilePaneInStore";
import { useWorkspacePaneLayout } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/useWorkspacePaneLayout";
import { RightPaneLinkTargetProvider } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/providers/RightPaneLinkTargetProvider";
import { WorkspaceGitStatusProvider } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/providers/WorkspaceGitStatusProvider";
import { FileDocumentStoreProvider } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/state/fileDocumentStore";
import type { PaneViewerData } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/types";
import { WorkspaceProvider } from "renderer/routes/_authenticated/_dashboard/workspace/providers/WorkspaceProvider";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { useStore } from "zustand";
import { primaryChatPane } from "./sessionSplit";

interface ColumnData {
	workspaceId: string;
}

function Notice({ children }: { children: ReactNode }) {
	return (
		<div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
			{children}
		</div>
	);
}

/** A session's main chat, live, inside that session's own workspace context. */
function ColumnChat({
	workspaceId,
	isActive,
}: {
	workspaceId: string;
	isActive: boolean;
}) {
	const navigate = useNavigate();
	// The same persisted layout the session's own view uses, so anything the
	// chat changes here (model, queued prompts, a forked chat) is there too.
	const { store, isLayoutReady } = useWorkspacePaneLayout();
	const tabs = useStore(store, (state) => state.tabs);
	const activeTabId = useStore(store, (state) => state.activeTabId);
	const found = useMemo(
		() => primaryChatPane({ tabs, activeTabId }),
		[tabs, activeTabId],
	);
	const ctx = useMemo<RendererContext<PaneViewerData> | null>(() => {
		if (!found) return null;
		const { tab, pane } = found;
		return {
			pane: { ...pane, parentDirection: null },
			tab: { ...tab, position: 0 },
			isActive,
			store,
			actions: {
				close: () => {},
				focus: () => {},
				pin: () => {},
				split: () => {},
				setTitle: (title) =>
					store.getState().setPaneTitleOverride({
						tabId: tab.id,
						paneId: pane.id,
						titleOverride: title,
					}),
				updateData: (data) =>
					store.getState().setPaneData({ paneId: pane.id, data }),
			},
			headerActions: null,
		};
	}, [found, isActive, store]);

	const openSession = () => void navigateToWorkspace(workspaceId, navigate);

	if (!ctx || !found) {
		return isLayoutReady ? (
			<Notice>
				这个会话里还没有聊天。
				<Button size="sm" variant="outline" onClick={openSession}>
					打开会话
				</Button>
			</Notice>
		) : null;
	}
	// ponytail: files, diffs and folders a chat links to open in the session's
	// own view, which this jumps to; an in-column viewer would need the whole
	// workspace page around each column.
	return (
		<FileDocumentStoreProvider stores={[store]}>
			<ChatPane
				key={found.pane.id}
				ctx={ctx}
				workspaceId={workspaceId}
				onOpenFile={(path, _newTab, position) => {
					openFilePaneInStore(store, path, true, position);
					openSession();
				}}
				onOpenDiff={openSession}
				onRevealPath={openSession}
			/>
		</FileDocumentStoreProvider>
	);
}

function SessionColumn({
	workspaceId,
	isActive,
}: {
	workspaceId: string;
	isActive: boolean;
}) {
	const { workspaces } = useHostWorkspaces();
	const workspace = workspaces.find(
		(candidate) => candidate.id === workspaceId,
	);
	if (!workspace) {
		return <Notice>找不到这个会话：可能已删除，或它所在的设备没连上。</Notice>;
	}
	return (
		<WorkspaceProvider workspace={workspace}>
			<WorkspaceGitStatusProvider workspaceId={workspaceId}>
				<RightPaneLinkTargetProvider value={null}>
					<ColumnChat workspaceId={workspaceId} isActive={isActive} />
				</RightPaneLinkTargetProvider>
			</WorkspaceGitStatusProvider>
		</WorkspaceProvider>
	);
}

/**
 * Several sessions' chats side by side on one screen, one resizable column
 * each. Each column is that session's real chat: send, stop and approve as
 * in its own view.
 */
export function SessionSplitView({ ids }: { ids: string[] }) {
	const navigate = useNavigate();
	const { workspaces } = useHostWorkspaces();
	const key = ids.join(",");

	// Fewer than two isn't side by side: show the one left on its own.
	useEffect(() => {
		const [only] = ids;
		if (ids.length >= 2) return;
		if (only) void navigateToWorkspace(only, navigate, { replace: true });
		else void navigate({ to: "/new-workspace", replace: true });
	}, [ids, navigate]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: key stands for ids
	const store = useMemo(() => {
		const tab = rowTab<ColumnData>(
			ids.map((workspaceId) => ({ kind: "session", data: { workspaceId } })),
			"同屏",
		);
		return createWorkspaceStore<ColumnData>({
			initialState: { version: 1, tabs: [tab], activeTabId: tab.id },
		});
	}, [key]);

	const registry = useMemo<PaneRegistry<ColumnData>>(() => {
		const nameOf = (id: string) =>
			workspaces.find((workspace) => workspace.id === id)?.name ?? "会话";
		return {
			session: {
				getTitle: (pane) => nameOf(pane.data.workspaceId),
				renderPane: (ctx) => (
					<SessionColumn
						workspaceId={ctx.pane.data.workspaceId}
						isActive={ctx.isActive}
					/>
				),
				paneActions: (_ctx, defaults) => [
					{
						key: "open-alone",
						icon: <LuMaximize2 className="size-3.5" />,
						tooltip: "单独打开这个会话",
						onClick: (ctx) =>
							void navigateToWorkspace(ctx.pane.data.workspaceId, navigate),
					},
					...defaults,
				],
				// Closing a column only takes it off this screen.
				onAfterClose: (pane) =>
					void navigate({
						to: "/sessions-split",
						search: {
							ids: ids.filter((id) => id !== pane.data.workspaceId).join(","),
						},
						replace: true,
					}),
			},
		};
	}, [workspaces, ids, navigate]);

	if (ids.length < 2) return null;
	return (
		<div className="flex h-full min-h-0 w-full flex-col p-1.5">
			<Workspace<ColumnData>
				store={store}
				registry={registry}
				appearance="cards"
				renderTabBar={() => null}
				onPaneError={(error) =>
					console.error("[SessionSplitView] column crashed", error)
				}
			/>
		</div>
	);
}
