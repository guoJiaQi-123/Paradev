import { describe, expect, test } from "bun:test";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkHtml } from "./check-html";
import {
	addUnlistedDocs,
	collectPages,
	docSchema,
	type Page,
	parseRows,
	spaceSchema,
} from "./data";
import { createDocsStore } from "./store";

/** A server whose cursor is the next page number, like the Miaoda app's. */
function pagedServer(
	total: number,
	size = 2,
	encode = (n: number) => String(n),
	decode = (cursor: string) => Number(cursor),
) {
	const calls: (string | undefined)[] = [];
	const fetchPage = async (cursor?: string): Promise<Page> => {
		calls.push(cursor);
		const page = cursor === undefined ? 1 : decode(cursor);
		if (
			!Number.isInteger(page) ||
			page < 1 ||
			(page - 1) * size >= Math.max(total, 1)
		) {
			if (page === 1) return { items: [], nextCursor: null };
			throw new Error(`no page ${cursor}`);
		}
		const items = Array.from(
			{ length: Math.min(size, total - (page - 1) * size) },
			(_, i) => (page - 1) * size + i,
		);
		return { items, nextCursor: page * size < total ? encode(page + 1) : null };
	};
	return { calls, fetchPage };
}

describe("collectPages", () => {
	test("a right guess fetches every page at once and keeps order", async () => {
		const server = pagedServer(5);
		const { items, pages } = await collectPages(server.fetchPage, 3);
		expect(items).toEqual([0, 1, 2, 3, 4]);
		expect(pages).toBe(3);
		expect(server.calls.sort()).toEqual(["2", "3", undefined].sort());
	});

	test("too high a guess ignores the missing pages", async () => {
		const server = pagedServer(3);
		expect((await collectPages(server.fetchPage, 5)).items).toEqual([0, 1, 2]);
	});

	test("too low a guess walks on one page at a time", async () => {
		const server = pagedServer(7);
		const { items, pages } = await collectPages(server.fetchPage, 1);
		expect(items).toEqual([0, 1, 2, 3, 4, 5, 6]);
		expect(pages).toBe(4);
	});

	test("a cursor that isn't the page number never uses a guessed page", async () => {
		// Cursors run one ahead of page numbers, so a guessed "2" returns page 1 again.
		const server = pagedServer(
			5,
			2,
			(n) => String(n + 1),
			(c) => Number(c) - 1,
		);
		const { items } = await collectPages(server.fetchPage, 3);
		expect(items).toEqual([0, 1, 2, 3, 4]);
	});

	test("a repeated cursor stops instead of looping", async () => {
		const loop = async (): Promise<Page> => ({ items: [1], nextCursor: "2" });
		await expect(collectPages(loop, 1)).rejects.toThrow("重复");
	});
});

test("parseRows fills missing fields and only skips rows without an id", () => {
	const { items, skipped } = parseRows(docSchema, [
		{
			id: "a",
			name: "A",
			folderPath: null,
			fileSize: null,
			updatedAt: null,
			projectName: "P",
		},
		{ name: "no id" },
	]);
	expect(skipped).toBe(1);
	expect(items[0]).toMatchObject({
		id: "a",
		folderPath: "",
		fileSize: 0,
		updatedAt: "",
	});
});

describe("checkHtml", () => {
	const good = `<!doctype html><html lang="zh-CN"><head><title>周报</title>
		<meta name="viewport" content="width=device-width">
		<style>@media print{}@media (prefers-color-scheme: dark){}</style></head>
		<body><h1>周报</h1><h2>进展</h2></body></html>`;

	test("a clean report passes", () => {
		expect(checkHtml(good)).toMatchObject({
			passed: true,
			errors: 0,
			warnings: 0,
		});
	});

	test("external resources and the template title are errors", () => {
		const bad = good
			.replace(
				"<title>周报</title>",
				"<title>HTML 报告规范 v1.1 · 怎样写一份完美的报告 · 2026-11-11</title>",
			)
			.replace(
				"</head>",
				'<script src="https://cdn.example.com/x.js"></script></head>',
			);
		const rules = checkHtml(bad).issues.map((i) => i.rule);
		expect(rules).toContain("zero-deps");
		expect(rules).toContain("template-identity");
	});
});

describe("docs store", () => {
	test("keeps one HTML version per report and reads it back exactly", async () => {
		const dir = await mkdtemp(join(tmpdir(), "project-docs-store-"));
		const store = createDocsStore(dir);
		await store.writeHtml("doc-1", "2026-12-01T00:00:00Z", "old");
		await store.writeHtml("doc-1", "2026-12-02T00:00:00Z", "new");
		expect(await store.readHtml("doc-1", "2026-12-01T00:00:00Z")).toBeNull();
		expect(await store.readHtml("doc-1", "2026-12-02T00:00:00Z")).toEqual({
			html: "new",
			updatedAt: "2026-12-02T00:00:00Z",
		});
		expect((await store.readHtml("doc-1"))?.html).toBe("new");
		expect(await readdir(join(dir, "html", "doc-1"))).toHaveLength(1);
	});

	// Report frames ask for ids by URL; nothing outside the cache's html folder is reachable.
	test("rejects ids that would leave the cache folder", async () => {
		const store = createDocsStore(
			await mkdtemp(join(tmpdir(), "project-docs-store-")),
		);
		await store.writeSnapshot({ spaces: [], documents: [] });
		await expect(store.writeHtml("../x", "v", "evil")).rejects.toThrow();
		expect(await store.readHtml("..", "lists.json")).toBeNull();
		expect(await store.readHtml("../lists")).toBeNull();
	});

	test("spaces and documents written at once both survive", async () => {
		const store = createDocsStore(
			await mkdtemp(join(tmpdir(), "project-docs-store-")),
		);
		const space = { id: "s", name: "S", documentCount: 1 };
		const doc = parseRows(docSchema, [{ id: "d", name: "D" }]).items;
		await Promise.all([
			store.writeSnapshot({ spaces: [space] }),
			store.writeSnapshot({ documents: doc }),
		]);
		expect(await store.readSnapshot()).toEqual({
			spaces: [space],
			documents: doc,
		});
	});
});

test("reports the full list leaves out are read from their own space", async () => {
	const docs = (space: string, ...ids: string[]) =>
		parseRows(
			docSchema,
			ids.map((id) => ({ id, projectId: space })),
		).items;
	const { items: spaces } = parseRows(spaceSchema, [
		{ id: "whole", name: "whole", documentCount: 1 },
		{ id: "unlisted", name: "unlisted", documentCount: 2 },
		{ id: "partly", name: "partly", documentCount: 2 },
		{ id: "unreachable", name: "unreachable", documentCount: 1 },
	]);
	const asked: string[] = [];

	const all = await addUnlistedDocs(
		[...docs("whole", "a"), ...docs("partly", "b")],
		spaces,
		async (space) => {
			asked.push(space);
			if (space === "unreachable") throw new Error("offline");
			return space === "partly"
				? docs("partly", "b", "c")
				: docs("unlisted", "d", "e");
		},
	);

	expect(asked).toEqual(["unlisted", "partly", "unreachable"]);
	expect(all.map((doc) => doc.id).sort()).toEqual(["a", "b", "c", "d", "e"]);
});
