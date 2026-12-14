import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useWorkspaceHostUrl } from "renderer/hooks/host-service/useWorkspaceHostUrl";
import { chatTransportFor } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/ChatSession/hooks/useSessionClient";

/** Chat session id to its title, for the chats of a workspace that have one. */
export function useChatSessionTitles(
	workspaceId: string,
	enabled: boolean,
): ReadonlyMap<string, string> {
	const hostUrl = useWorkspaceHostUrl(workspaceId);
	const { data } = useQuery({
		queryKey: ["chat-v3", hostUrl, "sessionTitles", workspaceId],
		queryFn: () =>
			chatTransportFor(hostUrl ?? "").listSessions({ workspaceId, limit: 200 }),
		enabled: enabled && hostUrl !== null,
		staleTime: 10_000,
	});
	return useMemo(
		() =>
			new Map(
				(data ?? []).flatMap((session) =>
					session.title ? [[session.sessionId, session.title] as const] : [],
				),
			),
		[data],
	);
}
