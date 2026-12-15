import { useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { randomUUID } from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo } from "react";
import { Alert } from "react-native";
import { useWorkspaceHost } from "@/hooks/useWorkspaceHost";
import { showActionSheet } from "@/lib/action-sheet";
import { getChatTransport } from "@/lib/chat";
import {
	getHostServiceClientByUrl,
	hostServiceUrl,
} from "@/lib/host-service/client";
import { HeaderToolbar } from "@/lib/navigation";
import { posthog } from "@/lib/posthog";
import {
	getHostTerminalsQueryKey,
	type TerminalRowData,
	useHostTerminals,
} from "@/screens/(authenticated)/(home)/home/hooks/useHostTerminals";
import { useTerminalTabOrderStore } from "@/screens/(authenticated)/stores/terminalTabOrderStore";
import { orderTerminalRows } from "../utils/orderTerminalRows";
import { resumeChat } from "../utils/resumeChat";
import { ChatShelf } from "./components/ChatShelf";
import { SessionList } from "./components/SessionList";
import { type ShelfChat, shelfChats } from "./utils/shelfChats";

const SHELF_REFETCH_MS = 10_000;

/**
 * Bottom sheet behind the tab strip's list button: the same sessions the strip
 * shows, as a vertical list you can reorder by handle, switch to, or close.
 * Reordering lives here rather than in the strip because a 28pt chip inside a
 * horizontal scroller has no room for a drag that doesn't fight the scroll.
 */
export function SessionsSheet() {
	const { t } = useLingui();
	const params = useLocalSearchParams<{ id: string; active?: string }>();
	const id = params.id;
	const router = useRouter();
	const queryClient = useQueryClient();
	const { workspace, host } = useWorkspaceHost(id ?? null);
	const { terminalsByWorkspace } = useHostTerminals(host, id);
	const hostUrl = host
		? hostServiceUrl(host.organizationId, host.machineId)
		: null;

	const savedOrder = useTerminalTabOrderStore((state) =>
		id ? state.orderByWorkspace[id] : undefined,
	);
	const setTabOrder = useTerminalTabOrderStore((state) => state.setTabOrder);
	const rows = useMemo(
		() =>
			orderTerminalRows(
				id ? (terminalsByWorkspace.get(id) ?? []) : [],
				savedOrder,
			),
		[terminalsByWorkspace, id, savedOrder],
	);

	const shelfKey = useMemo(
		() => ["host-chat-overview", hostUrl, id] as const,
		[hostUrl, id],
	);
	const overview = useQuery({
		queryKey: shelfKey,
		queryFn: () =>
			getHostServiceClientByUrl(hostUrl ?? "").sessions.overview.query({
				workspaceId: id ?? "",
			}),
		enabled: !!hostUrl && !!id,
		refetchInterval: SHELF_REFETCH_MS,
		retry: 1,
	});
	const shelf = useMemo(
		() =>
			overview.data
				? shelfChats(
						overview.data,
						rows.map((row) => ({
							terminalId: row.terminalId,
							harnessSessionId: row.chat?.harnessSessionId,
						})),
					)
				: null,
		[overview.data, rows],
	);

	const setMarks = useCallback(
		(sessionId: string, change: { archived?: boolean; pinned?: boolean }) => {
			if (!hostUrl || !id) return;
			void getHostServiceClientByUrl(hostUrl)
				.sessions.setMarks.mutate({
					workspaceId: id,
					sessionIds: [sessionId],
					...change,
				})
				.catch(() => Alert.alert("没能保存，请重试"))
				.finally(
					() => void queryClient.invalidateQueries({ queryKey: shelfKey }),
				);
		},
		[hostUrl, id, queryClient, shelfKey],
	);

	const openShelfChat = useCallback(
		(chat: ShelfChat) => {
			if (!hostUrl || !id || !host) return;
			if (!chat.harnessSessionId) {
				Alert.alert("这个聊天无法重新打开");
				return;
			}
			resumeChat({
				transport: getChatTransport(hostUrl),
				workspaceId: id,
				chat: {
					sessionId: chat.sessionId,
					harness: chat.harness,
					harnessSessionId: chat.harnessSessionId,
				},
				commandId: randomUUID(),
			})
				.then((sessionId) => {
					if (chat.archivedAt !== null)
						setMarks(chat.sessionId, { archived: false });
					void queryClient.invalidateQueries({
						queryKey: getHostTerminalsQueryKey(host.machineId),
					});
					router.dismissTo(`/(authenticated)/workspace/${id}?tab=${sessionId}`);
				})
				.catch(() => Alert.alert("没能重新打开这个聊天"));
		},
		[hostUrl, id, host, setMarks, queryClient, router],
	);

	const shelfActions = useCallback(
		(chat: ShelfChat) => {
			const archived = chat.archivedAt !== null;
			const actions = [
				...(archived
					? []
					: [
							{
								label: chat.pinnedAt === null ? "置顶" : "取消置顶",
								run: () =>
									setMarks(chat.sessionId, { pinned: chat.pinnedAt === null }),
							},
						]),
				{
					label: archived ? "恢复" : "归档",
					run: () => setMarks(chat.sessionId, { archived: !archived }),
				},
				{
					label: "复制会话编号",
					run: () => void Clipboard.setStringAsync(chat.sessionId),
				},
			];
			showActionSheet(
				{
					options: [...actions.map((action) => action.label), "取消"],
					cancelButtonIndex: actions.length,
				},
				(index) => actions[index]?.run(),
			);
		},
		[setMarks],
	);

	const handleReorder = useCallback(
		(terminalIds: string[]) => {
			if (id) setTabOrder(id, terminalIds);
		},
		[id, setTabOrder],
	);

	const handleSelect = useCallback(
		(terminalId: string) => {
			if (terminalId !== params.active) {
				posthog.capture("session_switched", {
					workspace_id: id ?? null,
					source: "sessions_sheet",
				});
			}
			router.dismissTo(`/(authenticated)/workspace/${id}?tab=${terminalId}`);
		},
		[router, id, params.active],
	);

	const handleClose = useCallback(
		(row: TerminalRowData) => {
			const close = (archive: boolean) => {
				if (!workspace || !hostUrl) return;
				const closing =
					row.kind === "chat"
						? getChatTransport(hostUrl).closeSession({
								sessionId: row.terminalId,
								userClosed: true,
							})
						: getHostServiceClientByUrl(hostUrl).terminal.killSession.mutate({
								terminalId: row.terminalId,
								workspaceId: workspace.id,
							});
				void closing
					// `finally` alone doesn't consume the rejection: a failed kill
					// would close the alert and leave the session running silently.
					.catch(() =>
						Alert.alert(
							t({
								message: "Could not close session",
							}),
						),
					)
					.finally(() => {
						if (!host) return;
						void queryClient.invalidateQueries({
							queryKey: getHostTerminalsQueryKey(host.machineId),
						});
					});
				if (archive) setMarks(row.terminalId, { archived: true });
			};
			Alert.alert(
				t({
					message: "Close session",
				}),
				row.title,
				[
					{
						text: t({ message: "Cancel" }),
						style: "cancel",
					},
					...(row.kind === "chat" && overview.isSuccess
						? [{ text: "关闭并归档", onPress: () => close(true) }]
						: []),
					{
						text: t({ message: "Close" }),
						style: "destructive",
						onPress: () => close(false),
					},
				],
			);
		},
		[workspace, hostUrl, host, queryClient, t, setMarks, overview.isSuccess],
	);

	// The list is the sheet's ONLY layout child — the toolbar renders null.
	// A wrapping View plus a flex-1 child lays out at zero height on a
	// formSheet's cold mount (same trap CommitsSheet hit).
	return (
		<>
			<HeaderToolbar placement="left">
				<HeaderToolbar.Button
					icon="close"
					accessibilityLabel={t({
						message: "Close",
					})}
					onPress={() => router.back()}
				/>
			</HeaderToolbar>
			<HeaderToolbar placement="right">
				<HeaderToolbar.Button
					icon="add"
					accessibilityLabel={t({
						message: "New session",
					})}
					onPress={() =>
						router.replace(`/(authenticated)/workspace/${id}/new-session`)
					}
				/>
			</HeaderToolbar>
			<SessionList
				rows={rows}
				activeTerminalId={params.active ?? null}
				onSelect={handleSelect}
				onReorder={handleReorder}
				onClose={handleClose}
				footer={
					shelf ? (
						<ChatShelf
							groups={shelf}
							onOpen={openShelfChat}
							onActions={shelfActions}
						/>
					) : null
				}
			/>
		</>
	);
}
