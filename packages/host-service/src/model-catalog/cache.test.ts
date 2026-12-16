import { expect, test } from "bun:test";
import type { AgentModelCatalog } from "@superset/shared/agent-models";
import { ModelCatalogCache } from "./cache";

const catalog: AgentModelCatalog = {
	models: [{ id: "one", label: "One" }],
	availability: "reported",
};

test("callers share one probe and its result until it expires", async () => {
	let now = 0;
	let loads = 0;
	const cache = new ModelCatalogCache(() => now, 10);
	const load = async () => {
		loads++;
		return catalog;
	};
	await Promise.all([cache.get("key", load), cache.get("key", load)]);
	await cache.get("key", load);
	expect(loads).toBe(1);
	now = 11;
	await cache.get("key", load);
	expect(loads).toBe(2);
});

test("a refresh waits for the new catalog instead of serving the cached one", async () => {
	const refreshed: AgentModelCatalog = {
		models: [{ id: "two", label: "Two" }],
		availability: "reported",
	};
	let call = 0;
	const cache = new ModelCatalogCache(() => 0, 10_000);
	const load = async () => (++call === 1 ? catalog : refreshed);

	expect(await cache.get("k", load)).toEqual(catalog);
	expect(await cache.get("k", load, true)).toEqual(refreshed);
	expect(await cache.get("k", load)).toEqual(refreshed);
	expect(call).toBe(2);
});

test("returns stale reported catalog immediately while refreshing in background", async () => {
	let now = 0;
	let releaseRefresh!: () => void;
	const refreshed: AgentModelCatalog = {
		models: [{ id: "two", label: "Two" }],
		availability: "reported",
	};
	let call = 0;
	const cache = new ModelCatalogCache(() => now, 10);
	const load = async () => {
		call++;
		if (call === 1) return catalog;
		await new Promise<void>((resolve) => {
			releaseRefresh = resolve;
		});
		return refreshed;
	};

	expect(await cache.get("k", load)).toEqual(catalog);
	now = 20;
	// Does not block on the in-flight refresh.
	expect(await cache.get("k", load)).toEqual(catalog);
	expect(call).toBe(2);

	releaseRefresh();
	await Promise.resolve();
	await Promise.resolve();
	expect(await cache.get("k", load)).toEqual(refreshed);
});
