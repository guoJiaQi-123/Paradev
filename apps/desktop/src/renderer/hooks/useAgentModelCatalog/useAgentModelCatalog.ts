import {
	type AgentModelCatalog,
	getAgentModelSupport,
	resolveAgentLaunchPresetId,
} from "@superset/shared/agent-models";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { getHostServiceClientByUrl } from "renderer/lib/host-service-client";
import { loadModelCatalog } from "./utils/loadModelCatalog";

type Surface = "chat" | "terminal";
type Agent = {
	id: string;
	presetId?: string;
	launchPresetId?: string;
	command?: string;
	/** Overrides the hook's surface for an agent that launches elsewhere. */
	surface?: Surface;
};
type Catalog = AgentModelCatalog & {
	/** Waiting for a first list; a later check for new models is silent. */
	loading: boolean;
	/** The host has answered, or failed to, at least once. */
	settled: boolean;
	key: string;
	load: () => void;
};

function bundledCatalog(agent: Agent): AgentModelCatalog {
	return {
		models:
			getAgentModelSupport(
				agent.launchPresetId ??
					resolveAgentLaunchPresetId(
						agent.presetId ?? agent.id,
						agent.command ?? agent.presetId ?? agent.id,
					),
			)?.models ?? [],
		availability: "unknown",
	};
}

export function useAgentModelCatalog(
	hostUrl: string | null,
	agents: readonly Agent[],
	surface: Surface,
	workspaceId?: string,
	projectId?: string,
	session?: { id: string; presetId: string },
): Record<string, Catalog> {
	const queryClient = useQueryClient();
	const queryKey = (agent: Agent) => {
		const matchedSessionId =
			agent.presetId === session?.presetId ? session?.id : undefined;
		return [
			"agent-model-catalog",
			hostUrl,
			agent.id,
			agent.surface ?? surface,
			matchedSessionId,
		];
	};
	const ask = (agent: Agent) => (refresh: boolean) =>
		getHostServiceClientByUrl(hostUrl as string).agents.models.query({
			agent: agent.id,
			surface: agent.surface ?? surface,
			workspaceId,
			projectId,
			sessionId: agent.presetId === session?.presetId ? session?.id : undefined,
			refresh,
		});
	const queries = useQueries({
		queries: agents.map((agent) => ({
			queryKey: queryKey(agent),
			queryFn: () => ask(agent)(false),
			enabled: false,
			gcTime: 30 * 60_000,
			retry: false,
		})),
	});
	return Object.fromEntries(
		agents.map((agent, index): [string, Catalog] => {
			const query = queries[index];
			const load = () => {
				if (!hostUrl) return;
				void loadModelCatalog(queryClient, queryKey(agent), ask(agent)).catch(
					() => undefined,
				);
			};
			return [
				agent.id,
				{
					...(query?.data ?? bundledCatalog(agent)),
					loading:
						(query?.isFetching ?? false) &&
						query?.data?.availability !== "reported",
					settled: query?.isFetched ?? false,
					key: JSON.stringify(queryKey(agent)),
					load,
				},
			];
		}),
	);
}
