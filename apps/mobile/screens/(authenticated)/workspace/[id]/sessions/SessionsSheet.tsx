import { useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { randomUUID } from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo } from "react";
import { Alert, ScrollView } from "react-native";
import { Text } from "@/components/ui/text";
import { useWorkspaceHost } from "@/hooks/useWorkspaceHost";
import { showActionSheet } from "@/lib/action-sheet";
import { getChatTransport } from "@/lib/chat";
import {
	getHostServiceClientByUrl,
	hostServiceUrl,
} from "@/lib/host-service/client";
import { HeaderToolbar } from "@/lib/navigation";
import {
	getHostTerminalsQueryKey,
	useHostTerminals,
} from "@/screens/(authenticated)/(home)/home/hooks/useHostTerminals";
import { resumeChat } from "../utils/resumeChat";
import { ChatShelf } from "./components/ChatShelf";
import { type ShelfChat, shelfChats } from "./utils/shelfChats";

const SHELF_REFETCH_MS = 10_000;

/** The chats the header menu does not list: pinned, closed and archived ones. */
export function SessionsSheet() {
	const { t } = useLingui();
	const params = useLocalSearchParams<{ id: string }>();
	const id = params.id;
	const router = useRouter();
	const queryClient = useQueryClient();
	const { host } = useWorkspaceHost(id ?? null);
	const { terminalsByWorkspace } = useHostTerminals(host, id);
	const hostUrl = host
		? hostServiceUrl(host.organizationId, host.machineId)
		: null;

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
						(terminalsByWorkspace.get(id ?? "") ?? []).map((row) => ({
							terminalId: row.terminalId,
							harnessSessionId: row.chat?.harnessSessionId,
						})),
					)
				: null,
		[overview.data, terminalsByWorkspace, id],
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
			<ScrollView
				className="bg-background flex-1"
				contentContainerClassName="px-2 pb-8"
				contentInsetAdjustmentBehavior="automatic"
			>
				{shelf ? (
					<ChatShelf
						groups={shelf}
						onOpen={openShelfChat}
						onActions={shelfActions}
					/>
				) : overview.isError ? (
					<Text className="text-muted-foreground px-3 pt-6 text-center text-sm">
						没能读取聊天列表
					</Text>
				) : null}
			</ScrollView>
		</>
	);
}
