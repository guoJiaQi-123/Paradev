import type { AppRouter } from "@superset/host-service/router";
import type { inferRouterOutputs } from "@trpc/server";
import { useEffect, useMemo, useState } from "react";
import { useOrgHosts } from "@/hooks/useOrgHosts";
import { useSession } from "@/lib/auth/client";
import {
	getHostServiceClientByUrl,
	hostServiceUrl,
} from "@/lib/host-service/client";

export type WatchResult =
	inferRouterOutputs<AppRouter>["discussionRooms"]["watch"];
export type RoomListEntry = WatchResult["rooms"][number];
export type FullRoom = NonNullable<WatchResult["room"]>;
export type Live = WatchResult["live"][string];

export interface HostTarget {
	hostId: string;
	url: string;
	name: string;
}

/** The online hosts of the active organization, with where to reach them. */
export function useRoomHosts(): { hosts: HostTarget[]; loading: boolean } {
	const { data: session } = useSession();
	const organizationId = session?.session?.activeOrganizationId ?? null;
	const { hosts, query } = useOrgHosts();
	const targets = useMemo(
		() =>
			organizationId
				? hosts
						.filter((h) => h.isOnline)
						.map((h) => ({
							hostId: h.machineId,
							url: hostServiceUrl(organizationId, h.machineId),
							name: h.name ?? h.machineId,
						}))
				: [],
		[hosts, organizationId],
	);
	return { hosts: targets, loading: query.isPending };
}

/**
 * Long-polls each host's discussion rooms: a request waits until something
 * changed, so speeches stream in without hammering the relay.
 */
export function useHostRooms(
	hosts: readonly HostTarget[],
	roomId: string | null,
): {
	results: Record<string, WatchResult>;
	errors: Record<string, string>;
} {
	const [results, setResults] = useState<Record<string, WatchResult>>({});
	const [errors, setErrors] = useState<Record<string, string>>({});
	const key = hosts.map((h) => h.url).join("\n");
	// biome-ignore lint/correctness/useExhaustiveDependencies: key stands for the hosts
	useEffect(() => {
		let stopped = false;
		const controllers: AbortController[] = [];
		for (const host of hosts) {
			void (async () => {
				let since = -1;
				let failures = 0;
				while (!stopped) {
					const controller = new AbortController();
					controllers.push(controller);
					try {
						const result = await getHostServiceClientByUrl(
							host.url,
						).discussionRooms.watch.query(
							{ since, roomId },
							{ signal: controller.signal },
						);
						if (stopped) return;
						failures = 0;
						since = result.version;
						setResults((r) => ({ ...r, [host.hostId]: result }));
						setErrors((e) => {
							if (!(host.hostId in e)) return e;
							const { [host.hostId]: _gone, ...rest } = e;
							return rest;
						});
					} catch (error) {
						if (stopped) return;
						failures++;
						since = -1;
						setErrors((e) => ({
							...e,
							[host.hostId]:
								error instanceof Error ? error.message : String(error),
						}));
						await new Promise((r) =>
							setTimeout(r, Math.min(15_000, 1000 * 2 ** failures)),
						);
					}
				}
			})();
		}
		return () => {
			stopped = true;
			for (const c of controllers) c.abort();
		};
	}, [key, roomId]);
	return { results, errors };
}

export const roomApi = (url: string) =>
	getHostServiceClientByUrl(url).discussionRooms;
