import { useLingui } from "@lingui/react/macro";
import { isMissingProcedureError } from "@superset/shared/missing-procedure-error";
import { CommandGroup, CommandItem } from "@superset/ui/command";
import { useLiveQuery } from "@tanstack/react-db";
import { keepPreviousData, useQueries } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { LuArchive, LuMessagesSquare } from "react-icons/lu";
import { chatTransportFor } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/ChatSession/hooks/useSessionClient";
import { useCollections } from "renderer/routes/_authenticated/providers/CollectionsProvider";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { useFrameStackStore } from "../../core/frames";
import { MatchedText } from "../MatchedText";
import {
	type SessionSearchHit,
	sessionSearchRows,
} from "./utils/sessionSearchRows";

const MIN_QUERY_CHARS = 2;
const MAX_QUERY_CHARS = 200;
const DEBOUNCE_MS = 250;
const MAX_ROWS = 8;

/** Chats on every host whose title or messages contain what is typed, archived ones marked. */
export function SessionSearchResults({ query }: { query: string }) {
	const { t } = useLingui();
	const navigate = useNavigate();
	const setOpen = useFrameStackStore((s) => s.setOpen);
	const trimmed = query.trim().slice(0, MAX_QUERY_CHARS).trim();
	const [debounced, setDebounced] = useState(trimmed);
	useEffect(() => {
		const timer = setTimeout(() => setDebounced(trimmed), DEBOUNCE_MS);
		return () => clearTimeout(timer);
	}, [trimmed]);

	const { workspaces, cache } = useHostWorkspaces();
	const hostUrls = useMemo(
		() =>
			[...new Set(workspaces.map((workspace) => workspace.hostId))]
				.filter((hostId) => !cache.isSandboxHost(hostId))
				.flatMap((hostId) => cache.resolveHostUrl(hostId) ?? []),
		[workspaces, cache],
	);
	const workspaceNames = useMemo(
		() =>
			new Map(
				workspaces.map((workspace) => [
					workspace.id,
					workspace.name || workspace.branch,
				]),
			),
		[workspaces],
	);
	const collections = useCollections();
	const { data: localStates = [] } = useLiveQuery(
		(q) =>
			q
				.from({ state: collections.workspaceLocalState })
				.select(({ state }) => ({
					workspaceId: state.workspaceId,
					isHidden: state.sidebarState.isHidden,
				})),
		[collections],
	);
	const archivedIds = useMemo(
		() =>
			new Set(
				localStates.flatMap((row) => (row.isHidden ? [row.workspaceId] : [])),
			),
		[localStates],
	);

	const searches = useQueries({
		queries: hostUrls.map((hostUrl) => ({
			queryKey: ["chat-v3", hostUrl, "searchSessions", debounced],
			queryFn: (): Promise<SessionSearchHit[]> =>
				chatTransportFor(hostUrl)
					.searchSessions({ query: debounced, limit: MAX_ROWS })
					.catch((error: unknown) => {
						if (isMissingProcedureError(error)) return [];
						throw error;
					}),
			enabled: debounced.length >= MIN_QUERY_CHARS,
			staleTime: 30_000,
			retry: false,
			placeholderData: keepPreviousData,
		})),
	});

	if (trimmed.length < MIN_QUERY_CHARS) return null;
	const stale =
		trimmed !== debounced ||
		searches.some((search) => search.isPlaceholderData);
	const rows = sessionSearchRows(
		searches.map((search) => search.data ?? []),
		workspaceNames,
		archivedIds,
		MAX_ROWS,
	);
	if (rows.length === 0) return null;

	return (
		<CommandGroup heading={t({ message: "Chats" })}>
			{rows.map(({ hit, workspaceName, archived }) => (
				<CommandItem
					key={hit.sessionId}
					value={`session-${hit.sessionId}`}
					disabled={stale}
					onSelect={() => {
						if (stale) return;
						setOpen(false);
						void navigate({
							to: "/workspace/$workspaceId",
							params: { workspaceId: hit.scopeId },
							search: {
								sessionId: hit.sessionId,
								focusRequestId: crypto.randomUUID(),
							},
						});
					}}
				>
					<LuMessagesSquare className="text-muted-foreground" />
					<div className="flex min-w-0 flex-1 flex-col">
						<span className="truncate">
							<MatchedText
								text={hit.title || t({ message: "Untitled chat" })}
								query={debounced}
							/>
						</span>
						<span className="truncate text-xs text-muted-foreground">
							{workspaceName}
							{hit.snippet ? " · " : ""}
							{hit.snippet ? (
								<MatchedText text={hit.snippet} query={debounced} />
							) : null}
						</span>
					</div>
					{archived ? (
						<span className="flex shrink-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
							<LuArchive className="size-3" />
							{t({ message: "Archived" })}
						</span>
					) : null}
				</CommandItem>
			))}
		</CommandGroup>
	);
}
