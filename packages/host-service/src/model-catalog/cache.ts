import type { AgentModelCatalog } from "@superset/shared/agent-models";

type Entry = { catalog: AgentModelCatalog; expiresAt: number };

const DEFAULT_TTL_MS = 15 * 60_000;
const FAILED_TTL_MS = 30_000;

/**
 * Shares one probe between callers and keeps reported catalogs for 15 minutes
 * with stale-while-revalidate: once expired, callers immediately receive the
 * last reported catalog while a single background refresh updates the cache.
 */
export class ModelCatalogCache {
	private entries = new Map<string, Entry>();
	private pending = new Map<string, Promise<AgentModelCatalog>>();
	constructor(
		private readonly now = Date.now,
		private readonly ttl = DEFAULT_TTL_MS,
		private readonly failedTtl = FAILED_TTL_MS,
	) {}
	private startLoad(
		key: string,
		load: () => Promise<AgentModelCatalog>,
	): Promise<AgentModelCatalog> {
		const existing = this.pending.get(key);
		if (existing) return existing;
		const work = load()
			.then((catalog) => {
				const ttl =
					catalog.availability === "reported"
						? this.ttl
						: Math.min(this.ttl, this.failedTtl);
				const prev = this.entries.get(key);
				// Do not clobber a previously reported catalog with a transient failure.
				if (
					catalog.availability !== "reported" &&
					prev?.catalog.availability === "reported"
				) {
					this.entries.set(key, {
						catalog: prev.catalog,
						expiresAt: this.now() + ttl,
					});
					return prev.catalog;
				}
				this.entries.set(key, { catalog, expiresAt: this.now() + ttl });
				return catalog;
			})
			.finally(() => {
				this.pending.delete(key);
			});
		this.pending.set(key, work);
		return work;
	}
	async get(
		key: string,
		load: () => Promise<AgentModelCatalog>,
		refresh = false,
	): Promise<AgentModelCatalog> {
		if (refresh) return this.startLoad(key, load);
		const hit = this.entries.get(key);
		if (hit && hit.expiresAt > this.now()) return hit.catalog;
		if (hit && hit.catalog.availability === "reported") {
			void this.startLoad(key, load).catch(() => undefined);
			return hit.catalog;
		}
		return this.startLoad(key, load);
	}
}
