import { expect, test } from "bun:test";
import type { AgentModelCatalog } from "@superset/shared/agent-models";
import { QueryClient } from "@tanstack/react-query";
import { loadModelCatalog } from "./loadModelCatalog";

const KEY = ["agent-model-catalog", "host", "codex"];
const catalog = (...ids: string[]): AgentModelCatalog => ({
	availability: "reported",
	models: ids.map((id) => ({ id, label: id })),
});
const shownIds = (client: QueryClient) =>
	client.getQueryData<AgentModelCatalog>(KEY)?.models.map(({ id }) => id);

test("the cached list shows while the agent is still being asked", async () => {
	const client = new QueryClient();
	const probe = Promise.withResolvers<AgentModelCatalog>();
	const probing = Promise.withResolvers<void>();

	const loaded = loadModelCatalog(client, KEY, async (refresh) => {
		if (!refresh) return catalog("sol");
		probing.resolve();
		return probe.promise;
	});
	await probing.promise;
	expect(shownIds(client)).toEqual(["sol"]);
	expect(client.isFetching({ queryKey: KEY, exact: true })).toBe(0);

	probe.resolve(catalog("sol", "astra"));
	await loaded;
	expect(shownIds(client)).toEqual(["sol", "astra"]);
});

test("opening the list again right away asks the host nothing", async () => {
	const client = new QueryClient();
	const asked: boolean[] = [];
	const ask = async (refresh: boolean) => {
		asked.push(refresh);
		return catalog("sol");
	};

	await loadModelCatalog(client, KEY, ask);
	await loadModelCatalog(client, KEY, ask);

	expect(asked).toEqual([false, true]);
});
