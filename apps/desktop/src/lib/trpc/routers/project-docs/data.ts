import { z } from "zod";

/** The server's maximum page size; fewer pages means fewer round trips. */
export const PAGE_LIMIT = 50;

// Lenient on purpose: a field the server drops or nulls falls back to a default
// instead of hiding the whole row. Only a row without an id is skipped, and counted.
const text = z
	.string()
	.nullish()
	.transform((v) => v ?? "");
const count = z
	.number()
	.nullish()
	.transform((v) => v ?? 0);

export const spaceSchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1),
	description: z.string().nullish(),
	role: z.string().nullish(),
	startDate: z.string().nullish(),
	endDate: z.string().nullish(),
	documentCount: count,
	permission: z.string().nullish(),
	url: z.string().nullish(),
});

export const docSchema = z.object({
	id: z.string().min(1),
	name: z
		.string()
		.nullish()
		.transform((v) => v || "Untitled"),
	projectId: text,
	projectName: text,
	folderPath: text,
	parentId: z.string().nullish(),
	fileSize: count,
	updatedAt: text,
	canEdit: z.boolean().nullish(),
	previewUrl: z.string().nullish(),
	workspaceUrl: z.string().nullish(),
});

export type ProjectDocsSpace = z.output<typeof spaceSchema>;
export type ProjectDocsItem = z.output<typeof docSchema>;

export function parseRows<S extends z.ZodType>(
	schema: S,
	rows: unknown[],
): { items: z.output<S>[]; skipped: number } {
	const items: z.output<S>[] = [];
	for (const row of rows) {
		const parsed = schema.safeParse(row);
		if (parsed.success) items.push(parsed.data);
	}
	return { items, skipped: rows.length - items.length };
}

export interface Page {
	items: unknown[];
	nextCursor: string | null;
}

export function asPage(value: unknown): Page {
	const page = value as Partial<Page> | null;
	if (!Array.isArray(page?.items))
		throw new Error("妙搭返回的分页数据缺少 items");
	if (page.nextCursor !== null && typeof page.nextCursor !== "string") {
		throw new Error("妙搭返回的分页游标格式不对");
	}
	return { items: page.items, nextCursor: page.nextCursor };
}

/**
 * Fetch every page, `guess` of them at once. The server's cursor is the next
 * page number, so pages 2..guess are requested up front. A speculative page is
 * used only when the page before it really pointed at it; otherwise the walk
 * continues one page at a time. The result always equals walking the cursor
 * chain sequentially, just with fewer round trips when the guess is right.
 */
export async function collectPages(
	fetchPage: (cursor?: string) => Promise<Page>,
	guess: number,
): Promise<{ items: unknown[]; pages: number }> {
	const ahead = Array.from({ length: Math.max(1, guess) - 1 }, (_, i) =>
		// A wrong guess may hit a page that doesn't exist; that only costs the guess.
		fetchPage(String(i + 2)).catch(() => null),
	);
	let page = await fetchPage();
	const items: unknown[] = [];
	const seen = new Set<string>();
	let pages = 1;
	// Index of the speculative page that would follow `page`, or -1 once the chain left the guess.
	let next = 0;
	while (true) {
		items.push(...page.items);
		const cursor = page.nextCursor;
		if (cursor === null) return { items, pages };
		if (seen.has(cursor)) throw new Error("妙搭返回了重复的分页游标");
		seen.add(cursor);
		const guessed =
			next >= 0 && next < ahead.length && cursor === String(next + 2)
				? await ahead[next]
				: null;
		next = guessed ? next + 1 : -1;
		page = guessed ?? (await fetchPage(cursor));
		pages++;
	}
}

/**
 * The server's list of all documents leaves out every report of some spaces,
 * so a space that counts more than the list holds is read on its own.
 */
export async function addUnlistedDocs(
	documents: ProjectDocsItem[],
	spaces: ProjectDocsSpace[],
	fetchSpaceDocs: (spaceId: string) => Promise<ProjectDocsItem[]>,
): Promise<ProjectDocsItem[]> {
	const listed = new Map<string, number>();
	for (const doc of documents)
		listed.set(doc.projectId, (listed.get(doc.projectId) ?? 0) + 1);
	const found = await Promise.all(
		spaces
			.filter((space) => space.documentCount > (listed.get(space.id) ?? 0))
			.map((space) => fetchSpaceDocs(space.id).catch(() => [])),
	);
	const byId = new Map(
		[...documents, ...found.flat()].map((doc) => [doc.id, doc]),
	);
	return [...byId.values()];
}
