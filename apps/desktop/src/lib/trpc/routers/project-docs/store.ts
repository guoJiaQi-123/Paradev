import {
	mkdir,
	readdir,
	readFile,
	rename,
	rm,
	stat,
	writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import type { ProjectDocsItem, ProjectDocsSpace } from "./data";

/**
 * On-disk copy of the last lists and of each report's HTML, so the page paints
 * instantly after a restart and a report version is downloaded only once.
 * HTML is keyed by (document id, updatedAt): a version never changes, so a hit
 * never needs the network.
 *
 * ponytail: no total size cap; one version per report viewed is kept. Add LRU
 * pruning if the cache folder ever gets large.
 */
export interface Snapshot {
	spaces: ProjectDocsSpace[];
	documents: ProjectDocsItem[];
}

export function createDocsStore(dir: string) {
	const listsFile = join(dir, "lists.json");
	const htmlDir = (id: string) => {
		// Ids come from frame URLs too; keep them to plain names inside the cache.
		if (!/^[\w-]{1,128}$/.test(id)) throw new Error("bad document id");
		return join(dir, "html", id);
	};
	const versionFile = (id: string, updatedAt: string) =>
		join(htmlDir(id), `${encodeURIComponent(updatedAt || "unknown")}.html`);

	async function writeAtomic(file: string, data: string) {
		const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
		await writeFile(tmp, data, { encoding: "utf8", mode: 0o600 });
		await rename(tmp, file);
	}

	async function readSnapshot(): Promise<Snapshot | null> {
		try {
			const parsed = JSON.parse(
				await readFile(listsFile, "utf8"),
			) as Partial<Snapshot>;
			return { spaces: parsed.spaces ?? [], documents: parsed.documents ?? [] };
		} catch {
			return null;
		}
	}

	// Spaces and documents land separately; queue the read-merge-writes so neither loses the other.
	let snapshotWrites: Promise<void> = Promise.resolve();

	return {
		readSnapshot,

		writeSnapshot(patch: Partial<Snapshot>) {
			snapshotWrites = snapshotWrites
				.catch(() => undefined)
				.then(async () => {
					const current = (await readSnapshot()) ?? {
						spaces: [],
						documents: [],
					};
					await mkdir(dir, { recursive: true, mode: 0o700 });
					await writeAtomic(
						listsFile,
						JSON.stringify({ ...current, ...patch }),
					);
				});
			return snapshotWrites;
		},

		/** The cached HTML of that exact version, or the newest cached one when no version is given. */
		async readHtml(
			id: string,
			updatedAt?: string,
		): Promise<{ html: string; updatedAt: string } | null> {
			try {
				if (updatedAt !== undefined) {
					return {
						html: await readFile(versionFile(id, updatedAt), "utf8"),
						updatedAt,
					};
				}
				const names = (await readdir(htmlDir(id))).filter((n) =>
					n.endsWith(".html"),
				);
				const dated = await Promise.all(
					names.map(async (n) => ({
						n,
						t: (await stat(join(htmlDir(id), n))).mtimeMs,
					})),
				);
				const newest = dated.sort((a, b) => b.t - a.t)[0]?.n;
				if (!newest) return null;
				return {
					html: await readFile(join(htmlDir(id), newest), "utf8"),
					updatedAt: decodeURIComponent(newest.slice(0, -".html".length)),
				};
			} catch {
				return null;
			}
		},

		/** Store one version and drop the older ones of the same report. */
		async writeHtml(id: string, updatedAt: string, html: string) {
			const folder = htmlDir(id);
			await mkdir(folder, { recursive: true, mode: 0o700 });
			const file = versionFile(id, updatedAt);
			await writeAtomic(file, html);
			for (const name of await readdir(folder)) {
				const path = join(folder, name);
				if (path !== file) await rm(path, { force: true });
			}
		},
	};
}
