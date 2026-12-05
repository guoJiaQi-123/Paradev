import type { Room } from "@superset/host-service/discussion-rooms";
import { buildHostRoutingKey } from "@superset/shared/host-routing";
import { useCallback, useEffect, useMemo } from "react";
import { useRelayUrl } from "renderer/hooks/useRelayUrl";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { useLocalHostService } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider";
import { migrateLocalRooms, useRoomsStore, useRoomsSync } from "./roomEngine";

/** How to reach a host, the same way an open workspace does. */
export function useHostUrlResolver() {
	const { cache } = useHostWorkspaces();
	const { machineId, activeHostUrl } = useLocalHostService();
	const relayUrl = useRelayUrl();
	return useCallback(
		(target: Pick<Room, "hostId" | "organizationId">): string | null =>
			cache.resolveHostUrl(target.hostId) ??
			(target.hostId === machineId
				? (activeHostUrl ?? null)
				: relayUrl
					? `${relayUrl}/hosts/${buildHostRoutingKey(target.organizationId, target.hostId)}`
					: null),
		[cache, machineId, activeHostUrl, relayUrl],
	);
}

/**
 * Keeps discussion rooms in step from any page, so the rail can show that a
 * discussion is running and a notification says when one stops.
 */
export function DiscussionRoomsSync() {
	const resolveHost = useHostUrlResolver();
	const { workspaces } = useHostWorkspaces();
	// Rooms live on the hosts of their workspaces.
	const hostUrls = useMemo(
		() => [
			...new Set(
				workspaces.flatMap((w) => {
					const url = resolveHost(w);
					return url ? [url] : [];
				}),
			),
		],
		[workspaces, resolveHost],
	);
	const hostKey = hostUrls.join("\n");
	// biome-ignore lint/correctness/useExhaustiveDependencies: hostKey stands for the hosts
	useEffect(() => {
		if (hostKey) void migrateLocalRooms(resolveHost);
	}, [hostKey]);
	useRoomsSync(
		hostUrls,
		useRoomsStore((s) => s.selectedId),
	);
	return null;
}
