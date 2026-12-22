import { readFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { HTML_PREVIEW_SCHEME } from "@superset/shared/html-preview";
import { dialog } from "electron";
import { SUPERSET_HOME_DIR } from "main/lib/app-environment";
import { z } from "zod";
import { publicProcedure, router } from "../..";
import { checkHtml } from "./check-html";
import {
	addUnlistedDocs,
	asPage,
	collectPages,
	docSchema,
	PAGE_LIMIT,
	type ProjectDocsItem,
	type ProjectDocsSpace,
	parseRows,
	spaceSchema,
} from "./data";
import { callTool, login, prewarm } from "./mcp";
import { createDocsStore } from "./store";

export type { ProjectDocsItem, ProjectDocsSpace } from "./data";

const MAX_HTML_BYTES = 32 * 1024 * 1024;
// Bursts of requests (several windows, remounts) share one fetch; each page visit still revalidates.
const LIST_TTL_MS = 30_000;

const store = createDocsStore(join(SUPERSET_HOME_DIR, "project-docs-cache"));

/*
 * Reports are served to their frame from the preview scheme, with their own
 * policy as a header. A srcdoc frame would inherit the app's policy, which has
 * no 'unsafe-inline' for scripts, and every chart and tree would stay empty.
 * The frame stays sandboxed without allow-same-origin, so a report reaches the
 * web as it would on the Miaoda site but none of Paradev.
 */
const DOC_HOST = "project-doc";
const DOC_PREFIX = `${HTML_PREVIEW_SCHEME}://${DOC_HOST}/`;
const DOC_HEADERS = {
	"Content-Type": "text/html; charset=utf-8",
	"Content-Security-Policy": [
		"default-src 'none'",
		"script-src 'unsafe-inline' 'unsafe-eval' https: data: blob:",
		"style-src 'unsafe-inline' https: data:",
		"img-src https: http: data: blob:",
		"font-src https: data:",
		"media-src https: data: blob:",
		"connect-src https: data: blob:",
		"worker-src data: blob:",
		"form-action 'none'",
		"base-uri 'none'",
	].join("; "),
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "no-referrer",
	"Cache-Control": "no-store",
};

function docUrl(documentId: string, updatedAt: string) {
	return `${DOC_PREFIX}?id=${encodeURIComponent(documentId)}&v=${encodeURIComponent(updatedAt)}`;
}

export const isProjectDocUrl = (url: string) => url.startsWith(DOC_PREFIX);

/** Answers a report frame from the disk cache that `readDoc` filled. */
export async function serveProjectDoc(request: Request): Promise<Response> {
	const params = new URL(request.url).searchParams;
	const id = params.get("id");
	const version = params.get("v");
	const hit = id && version !== null ? await store.readHtml(id, version) : null;
	return hit
		? new Response(hit.html, { headers: DOC_HEADERS })
		: new Response("Not found", { status: 404 });
}

interface Cached<T> {
	items: T[];
	skipped: number;
	at: number;
}
let spacesCache: Cached<ProjectDocsSpace> | null = null;
let docsCache: Cached<ProjectDocsItem> | null = null;
// Pages the document list took last time: that many are fetched at once next time.
let docPagesGuess = 2;

// Reads asked for while the same read is in flight share it. Writes never do.
const inflight = new Map<string, Promise<unknown>>();
function shared<T>(key: string, work: () => Promise<T>): Promise<T> {
	const pending = inflight.get(key) as Promise<T> | undefined;
	if (pending) return pending;
	const run = work().finally(() => inflight.delete(key));
	inflight.set(key, run);
	return run;
}

function errorMessage(err: unknown) {
	return err instanceof Error ? err.message : String(err);
}

function invalidateLists() {
	spacesCache = null;
	docsCache = null;
}

async function fetchAll(
	tool: string,
	guess: number,
	filter: { space?: string } = {},
) {
	return collectPages(
		async (cursor) =>
			asPage(
				await callTool(tool, {
					...filter,
					limit: PAGE_LIMIT,
					...(cursor ? { cursor } : {}),
				}),
			),
		guess,
	);
}

async function loadSpaces(force?: boolean) {
	if (!force && spacesCache && Date.now() - spacesCache.at < LIST_TTL_MS)
		return spacesCache;
	return shared("spaces", async () => {
		const { items } = await fetchAll("spaces", 1);
		spacesCache = { ...parseRows(spaceSchema, items), at: Date.now() };
		void store
			.writeSnapshot({ spaces: spacesCache.items })
			.catch(() => undefined);
		return spacesCache;
	});
}

async function loadDocs(force?: boolean) {
	if (!force && docsCache && Date.now() - docsCache.at < LIST_TTL_MS)
		return docsCache;
	return shared("docs", async () => {
		const [{ items, pages }, spaces] = await Promise.all([
			fetchAll("documents_list", docPagesGuess),
			loadSpaces(force).catch(() => null),
		]);
		docPagesGuess = pages;
		const parsed = parseRows(docSchema, items);
		parsed.items = await addUnlistedDocs(
			parsed.items,
			spaces?.items ?? [],
			async (space) =>
				parseRows(
					docSchema,
					(await fetchAll("documents_list", 1, { space })).items,
				).items,
		);
		parsed.items.sort(
			(a, b) => Date.parse(b.updatedAt || "0") - Date.parse(a.updatedAt || "0"),
		);
		docsCache = { ...parsed, at: Date.now() };
		void store
			.writeSnapshot({ documents: docsCache.items })
			.catch(() => undefined);
		return docsCache;
	});
}

export const createProjectDocsRouter = () => {
	// Size the first speculative page fetch from what the disk remembers.
	void store.readSnapshot().then((s) => {
		if (s?.documents.length)
			docPagesGuess = Math.ceil(s.documents.length / PAGE_LIMIT);
	});
	setTimeout(prewarm, 5_000).unref?.();

	return router({
		/** Last known lists from disk, for painting before the network answers. */
		snapshot: publicProcedure.query(() => store.readSnapshot()),

		listSpaces: publicProcedure
			.input(z.object({ forceRefresh: z.boolean().optional() }).optional())
			.query(async ({ input }) => {
				try {
					const { items, skipped } = await loadSpaces(input?.forceRefresh);
					return { spaces: items, skipped, error: null };
				} catch (err) {
					const fallback =
						spacesCache?.items ?? (await store.readSnapshot())?.spaces ?? [];
					return { spaces: fallback, skipped: 0, error: errorMessage(err) };
				}
			}),

		listDocs: publicProcedure
			.input(z.object({ forceRefresh: z.boolean().optional() }).optional())
			.query(async ({ input }) => {
				try {
					const { items, skipped } = await loadDocs(input?.forceRefresh);
					return { documents: items, skipped, error: null };
				} catch (err) {
					const fallback =
						docsCache?.items ?? (await store.readSnapshot())?.documents ?? [];
					return { documents: fallback, skipped: 0, error: errorMessage(err) };
				}
			}),

		readDoc: publicProcedure
			.input(
				z.object({
					documentId: z.string().min(1),
					updatedAt: z.string().optional(),
					forceRefresh: z.boolean().optional(),
				}),
			)
			.query(async ({ input }) => {
				const { documentId, updatedAt } = input;
				if (!input.forceRefresh) {
					const hit = await store.readHtml(documentId, updatedAt);
					if (hit) {
						return {
							url: docUrl(documentId, hit.updatedAt),
							updatedAt: hit.updatedAt,
							error: null,
						};
					}
				}
				try {
					return await shared(`read:${documentId}`, async () => {
						const res = await callTool(
							"document_read",
							{ documentId },
							120_000,
						);
						const html = typeof res.html === "string" ? res.html : "";
						const doc = (res.document ?? {}) as { updatedAt?: unknown };
						const version =
							typeof doc.updatedAt === "string"
								? doc.updatedAt
								: (updatedAt ?? "");
						// The frame reads it back from disk; the HTML never crosses IPC.
						await store.writeHtml(documentId, version, html);
						return {
							url: docUrl(documentId, version),
							updatedAt: version,
							error: null,
						};
					});
				} catch (err) {
					const stale = await store.readHtml(documentId);
					return {
						url: stale ? docUrl(documentId, stale.updatedAt) : null,
						updatedAt: stale?.updatedAt ?? null,
						error: errorMessage(err),
					};
				}
			}),

		createShare: publicProcedure
			.input(
				z.object({
					documentId: z.string().min(1),
					membersOnly: z.boolean().optional(),
				}),
			)
			.mutation(async ({ input }) => {
				const res = await callTool("share", {
					documentId: input.documentId,
					scope: input.membersOnly ? "members" : "link",
				});
				const url = typeof res.url === "string" ? res.url : "";
				if (!url) throw new Error("未返回分享链接");
				return {
					url,
					shareId: typeof res.shareId === "string" ? res.shareId : "",
				};
			}),

		ensureSpace: publicProcedure
			.input(
				z.object({
					name: z.string().trim().min(1),
					description: z.string().optional(),
				}),
			)
			.mutation(async ({ input }) => {
				const description = input.description?.trim();
				const res = await callTool("ensure_space", {
					name: input.name,
					...(description ? { description } : {}),
				});
				invalidateLists();
				return res;
			}),

		pickHtmlFile: publicProcedure.mutation(async ({ ctx }) => {
			const options = {
				title: "选择要上传的 HTML 文件",
				properties: ["openFile" as const],
				filters: [{ name: "HTML Files", extensions: ["html", "htm"] }],
			};
			const win = ctx.senderWindow;
			const result = win
				? await dialog.showOpenDialog(win, options)
				: await dialog.showOpenDialog(options);
			if (result.canceled || result.filePaths.length === 0) {
				return { canceled: true as const, path: null };
			}
			return { canceled: false as const, path: result.filePaths[0] ?? null };
		}),

		uploadFile: publicProcedure
			.input(
				z.object({
					space: z.string().trim().min(1),
					filePath: z.string().trim().min(1),
					title: z.string().optional(),
				}),
			)
			.mutation(async ({ input }) => {
				if (
					![".html", ".htm"].includes(extname(input.filePath).toLowerCase())
				) {
					throw new Error("只支持 .html/.htm 文件");
				}
				const raw = await readFile(input.filePath);
				if (raw.length === 0 || raw.length > MAX_HTML_BYTES) {
					throw new Error("HTML 不能为空，且不能超过 32 MB");
				}
				const html = raw.toString("utf8");
				const check = checkHtml(html);
				const res = await callTool(
					"archive",
					{
						space: input.space,
						name:
							input.title?.trim() ||
							basename(input.filePath, extname(input.filePath)),
						html,
					},
					180_000,
				);
				invalidateLists();
				const doc = (res.document ?? {}) as Record<string, unknown>;
				const id = typeof doc.id === "string" ? doc.id : "";
				// The new version is already here; opening it right away needs no download.
				if (id && typeof doc.updatedAt === "string") {
					await store.writeHtml(id, doc.updatedAt, html).catch(() => undefined);
				}
				return {
					action: String(res.action ?? "uploaded"),
					documentId: id,
					name: String(doc.name ?? ""),
					previewUrl: String(doc.previewUrl ?? ""),
					check: {
						passed: check.passed,
						errors: check.errors,
						warnings: check.warnings,
					},
				};
			}),

		login: publicProcedure.mutation(async () => {
			const session = await login();
			invalidateLists();
			return session;
		}),
	});
};
