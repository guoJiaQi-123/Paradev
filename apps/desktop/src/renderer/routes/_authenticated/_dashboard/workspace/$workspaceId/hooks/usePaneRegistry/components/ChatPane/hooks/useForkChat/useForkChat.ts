import { useLingui } from "@lingui/react/macro";
import { errorMessage } from "@superset/i18n/errors";
import { createWorkspaceStore, type WorkspaceState } from "@superset/panes";
import {
	buildChatBranchContextPrompt,
	buildChatSessionHandoffPrompt,
} from "@superset/shared/session-handoff";
import { toast } from "@superset/ui/sonner";
import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import { navigateToWorkspace } from "renderer/routes/_authenticated/_dashboard/utils/workspace-navigation";
import { useCollections } from "renderer/routes/_authenticated/providers/CollectionsProvider";
import { useWorkspaceCreates } from "renderer/stores/workspace-creates";
import { queuePendingChatHandoff } from "renderer/stores/workspace-creates/queuePendingChatHandoff";
import { writeWorkspacePaneLayout } from "renderer/stores/workspace-creates/writeWorkspacePaneLayout";
import { useWorkspace } from "../../../../../../../providers/WorkspaceProvider";
import type { ChatPaneData, PaneViewerData } from "../../../../../../types";
import { ignoreChatTerminal } from "../../../../../../utils/closedChatSessions";
import { useChatWiring } from "../../../ChatSession/hooks/useSessionClient";

export type ChatForkSource = {
	sessionId?: string;
	agentId: string;
	agentLabel: string;
	/** The conversation as text (truncated to `fromItemId` when set). */
	transcript: string;
	fromItemId?: string;
};

/**
 * Branching a chat into a worktree of its own:
 * 1. Creates a new worktree off the current branch and copies uncommitted
 *    working-tree changes into it.
 * 2. Forks the chat session directly into the new workspace (`chat-v3` pane,
 *    seeded with the transcript up to `fromItemId`, with hidden branch context
 *    attached to the user's next message — never auto-runs).
 */
export function useForkChat(_workspaceId: string): {
	forkToWorktree: (source: ChatForkSource) => Promise<void>;
	canForkToWorktree: boolean;
} {
	const { t } = useLingui();
	const { workspace } = useWorkspace();
	const collections = useCollections();
	const navigate = useNavigate();
	const { submit } = useWorkspaceCreates();
	const { transport } = useChatWiring();
	const projectId = workspace.projectId;

	const forkToWorktree = useCallback(
		async (source: ChatForkSource) => {
			if (!projectId) {
				toast.error(
					t({ message: "This workspace has no project to branch from" }),
				);
				return;
			}
			try {
				const newWorkspaceId = crypto.randomUUID();
				const { completed } = submit({
					hostId: workspace.hostId,
					snapshot: {
						id: newWorkspaceId,
						projectId,
						name: t`${workspace.name} branch`,
						baseBranch: workspace.branch,
						copyUncommittedFromWorkspaceId: workspace.id,
					},
				});
				const outcome = await completed;
				if (!outcome.ok) throw new Error(outcome.error);

				let openedChat = false;
				if (source.sessionId) {
					const terminalId = crypto.randomUUID();
					ignoreChatTerminal(terminalId);
					const forked = await transport
						.forkSession({
							commandId: crypto.randomUUID(),
							sessionId: source.sessionId,
							workspaceId: outcome.workspaceId,
							terminalId,
							...(source.fromItemId ? { fromItemId: source.fromItemId } : {}),
							handoffPrompt: buildChatBranchContextPrompt({
								transcript: source.transcript,
								sourceAgentLabel: source.agentLabel,
								sourceWorktree: workspace.name,
								copiedUncommitted: true,
							}),
						})
						.catch((error: unknown) => {
							console.warn(
								"[useForkChat] cross-worktree forkSession failed, falling back",
								error,
							);
							return null;
						});

					if (forked) {
						if (!collections.workspaceLocalState.get(outcome.workspaceId)) {
							writeWorkspacePaneLayout(
								collections,
								{ id: outcome.workspaceId, projectId },
								[],
								[],
							);
						}
						const row = collections.workspaceLocalState.get(
							outcome.workspaceId,
						);
						const store = createWorkspaceStore<PaneViewerData>({
							initialState: row?.paneLayout as
								| WorkspaceState<PaneViewerData>
								| undefined,
						});
						store.getState().addTab({
							panes: [
								{
									kind: "chat-v3",
									titleOverride: source.agentLabel,
									data: {
										terminalId,
										sessionId: forked.sessionId,
										agent: { id: source.agentId },
									} satisfies ChatPaneData,
								},
							],
						});
						collections.workspaceLocalState.update(
							outcome.workspaceId,
							(draft) => {
								draft.paneLayout = store.getState();
							},
						);
						openedChat = true;
					}
				}

				if (!openedChat) {
					queuePendingChatHandoff(
						collections,
						{ id: outcome.workspaceId, projectId },
						{
							agentId: source.agentId,
							prompt: buildChatSessionHandoffPrompt({
								transcript: source.transcript,
								sourceAgentLabel: source.agentLabel,
								sourceWorktree: workspace.name,
							}),
						},
					);
				}
				navigateToWorkspace(outcome.workspaceId, navigate);
			} catch (error) {
				toast.error(t({ message: "Couldn't branch into a new worktree" }), {
					description: errorMessage(error, t({ message: "Unknown error" })),
				});
			}
		},
		[
			submit,
			transport,
			collections,
			navigate,
			projectId,
			workspace.id,
			workspace.hostId,
			workspace.branch,
			workspace.name,
			t,
		],
	);

	return { forkToWorktree, canForkToWorktree: projectId !== null };
}
