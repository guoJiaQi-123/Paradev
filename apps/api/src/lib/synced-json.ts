import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Small settings desktop and phone share through this API, one JSON file
 * each under ~/.paradev/synced. Writes go one at a time per file and land
 * whole (tmp + rename), so two devices saving at once cannot interleave.
 */
const ROOT = join(homedir(), ".paradev", "synced");
const queues = new Map<string, Promise<unknown>>();

export async function readSynced<T>(name: string, fallback: T): Promise<T> {
	try {
		return JSON.parse(await readFile(join(ROOT, `${name}.json`), "utf-8")) as T;
	} catch {
		return fallback;
	}
}

/** Reads, applies `change`, writes — serialized per file. */
export function updateSynced<T>(
	name: string,
	fallback: T,
	change: (current: T) => T,
): Promise<T> {
	const run = (queues.get(name) ?? Promise.resolve()).then(async () => {
		const next = change(await readSynced(name, fallback));
		await mkdir(ROOT, { recursive: true });
		const file = join(ROOT, `${name}.json`);
		const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
		await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, "utf-8");
		await rename(tmp, file);
		return next;
	});
	queues.set(
		name,
		run.catch(() => undefined),
	);
	return run;
}
