import {
	mkdir,
	readdir,
	readFile,
	rename,
	rm,
	writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { SUPERSET_HOME_DIR } from "main/lib/app-environment";
import { z } from "zod";
import { publicProcedure, router } from "..";

/**
 * Discussion rooms are kept as one JSON file each on this machine. The
 * renderer owns the shape (and runs the discussion); this only stores it.
 * ponytail: every list reads every file — fine for tens of rooms; index them
 * if that ever grows into the hundreds.
 */
const DIR = join(SUPERSET_HOME_DIR, "discussion-rooms");
const roomId = z.string().regex(/^[a-z0-9-]{8,64}$/);
const fileOf = (id: string) => join(DIR, `${id}.json`);

/** One file operation per room at a time, so a late save can't bring back a deleted room. */
const chains = new Map<string, Promise<unknown>>();
function serial<T>(id: string, fn: () => Promise<T>): Promise<T> {
	const next = (chains.get(id) ?? Promise.resolve())
		.catch(() => undefined)
		.then(fn);
	chains.set(id, next);
	void next.finally(() => {
		if (chains.get(id) === next) chains.delete(id);
	});
	return next;
}

export function createDiscussionRoomsRouter() {
	return router({
		list: publicProcedure.query(async () => {
			await mkdir(DIR, { recursive: true });
			const names = (await readdir(DIR)).filter((n) => n.endsWith(".json"));
			const rooms = await Promise.all(
				names.map((n) =>
					readFile(join(DIR, n), "utf8")
						.then((text) => JSON.parse(text) as unknown)
						.catch(() => null),
				),
			);
			return rooms.filter((r) => r !== null);
		}),

		save: publicProcedure
			.input(z.object({ id: roomId }).passthrough())
			.mutation(({ input }) =>
				serial(input.id, async () => {
					await mkdir(DIR, { recursive: true });
					// Write then rename, so a crash mid-write never leaves half a room.
					const tmp = `${fileOf(input.id)}.tmp`;
					await writeFile(tmp, JSON.stringify(input));
					await rename(tmp, fileOf(input.id));
				}),
			),

		delete: publicProcedure
			.input(z.object({ id: roomId }))
			.mutation(({ input }) =>
				serial(input.id, () => rm(fileOf(input.id), { force: true })),
			),
	});
}
