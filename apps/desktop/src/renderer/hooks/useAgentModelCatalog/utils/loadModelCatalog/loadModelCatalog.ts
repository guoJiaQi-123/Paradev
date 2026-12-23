import type { AgentModelCatalog } from "@superset/shared/agent-models";
import type { QueryClient, QueryKey } from "@tanstack/react-query";

const PROBE_EVERY_MS = 30_000;

/**
 * Fills the list from the host's cache at once, then has the host ask the
 * agent itself. That takes seconds, so its answer replaces the list quietly.
 */
export async function loadModelCatalog(
	queryClient: QueryClient,
	queryKey: QueryKey,
	ask: (refresh: boolean) => Promise<AgentModelCatalog>,
): Promise<void> {
	await queryClient.fetchQuery<AgentModelCatalog>({
		queryKey,
		queryFn: () => ask(false),
		staleTime: ({ state }) =>
			state.data?.availability === "reported" ? Number.POSITIVE_INFINITY : 0,
		retry: false,
	});
	const probed = await queryClient.fetchQuery({
		queryKey: [...queryKey, "probe"],
		queryFn: () => ask(true),
		staleTime: PROBE_EVERY_MS,
		retry: false,
	});
	if (probed.availability === "reported") {
		queryClient.setQueryData(queryKey, probed);
	}
}
