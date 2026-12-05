import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { dialog, shell } from "electron";
import { z } from "zod";
import { publicProcedure, router } from "..";
import { getProcessEnvWithShellPath } from "./utils/shell-env";

const execFileAsync = promisify(execFile);

const APP_BASE_URL = "https://bytedance.feishuapp.com/app/app_17ht39p2fw7";

const CLI_CANDIDATES = [
	join(
		homedir(),
		".agents",
		"skills",
		"project-html-docs",
		"scripts",
		"project_docs_cli.py",
	),
	join(
		homedir(),
		".pi",
		"agent",
		"skills",
		"project-html-docs",
		"scripts",
		"project_docs_cli.py",
	),
	join(
		homedir(),
		".codex",
		"skills",
		"project-html-docs",
		"scripts",
		"project_docs_cli.py",
	),
	join(
		homedir(),
		".claude",
		"skills",
		"project-html-docs",
		"scripts",
		"project_docs_cli.py",
	),
];

function findCliPath(): string | null {
	for (const candidate of CLI_CANDIDATES) {
		if (existsSync(candidate)) return candidate;
	}
	return null;
}

const spaceSchema = z.object({
	id: z.string(),
	name: z.string(),
	description: z.string().nullable().optional(),
	role: z.string().nullable().optional(),
	startDate: z.string().nullable().optional(),
	endDate: z.string().nullable().optional(),
	documentCount: z.number().default(0),
	permission: z.string().optional(),
	url: z.string().optional(),
});

const docItemSchema = z.object({
	id: z.string(),
	name: z.string(),
	projectId: z.string(),
	projectName: z.string(),
	folderPath: z.string().default(""),
	parentId: z.string().nullable().optional(),
	fileSize: z.number().default(0),
	updatedAt: z.string(),
	canEdit: z.boolean().optional(),
	previewUrl: z.string().optional(),
	workspaceUrl: z.string().optional(),
});

export type ProjectDocsSpace = z.infer<typeof spaceSchema>;
export type ProjectDocsItem = z.infer<typeof docItemSchema>;

const LIST_TTL_MS = 5 * 60_000;
const HTML_TTL_MS = 5 * 60_000;

let spacesCache: { data: ProjectDocsSpace[]; expiresAt: number } | null = null;
const docsCache = new Map<
	string,
	{ data: ProjectDocsItem[]; expiresAt: number }
>();
const htmlCache = new Map<
	string,
	{
		html: string;
		updatedAt: string;
		document: {
			id: string;
			name: string;
			projectId: string;
			projectName: string;
			fileSize: number;
			updatedAt: string;
			previewUrl: string;
			workspaceUrl: string;
		};
		expiresAt: number;
	}
>();

function invalidateListCaches() {
	spacesCache = null;
	docsCache.clear();
}

function parseJsonOutput(stdout: string): Record<string, unknown> {
	const trimmed = stdout.trim();
	const start = trimmed.indexOf("{");
	if (start === -1) {
		throw new Error("CLI 未返回有效的 JSON 数据");
	}
	return JSON.parse(trimmed.slice(start)) as Record<string, unknown>;
}

// Read requests from multiple windows share one CLI invocation. Writes are
// never deduplicated or retried automatically.
const pendingReads = new Map<string, Promise<Record<string, unknown>>>();
function runCli(args: string[], timeoutMs = 90_000): Promise<Record<string, unknown>> {
	if (!["list-spaces", "list-docs", "download"].includes(args[0] ?? "")) {
		return executeCli(args, timeoutMs);
	}
	const key = JSON.stringify(args);
	const pending = pendingReads.get(key);
	if (pending) return pending;
	const work = executeCli(args, timeoutMs).finally(() => pendingReads.delete(key));
	pendingReads.set(key, work);
	return work;
}

async function executeCli(
	args: string[],
	timeoutMs: number,
): Promise<Record<string, unknown>> {
	const cliPath = findCliPath();
	if (!cliPath) {
		throw new Error(
			"未找到 project_docs_cli.py，请先安装 project-html-docs skill",
		);
	}
	const env = await getProcessEnvWithShellPath();
	try {
		const { stdout } = await execFileAsync("/usr/bin/python3", [cliPath, ...args], {
			timeout: timeoutMs,
			maxBuffer: 40 * 1024 * 1024,
			env,
		});
		const parsed = parseJsonOutput(stdout);
		if (parsed.ok !== true) {
			throw new Error(
				typeof parsed.error === "string" ? parsed.error : "妙搭项目文档台调用失败",
			);
		}
		return parsed;
	} catch (err) {
		const execErr = err as {
			stderr?: string;
			stdout?: string;
			message?: string;
			killed?: boolean;
		};
		if (execErr.killed) {
			throw new Error("请求项目文档台超时，请稍后重试或检查登录状态");
		}
		for (const stream of [execErr.stderr, execErr.stdout]) {
			if (!stream) continue;
			const start = stream.lastIndexOf("{");
			if (start !== -1) {
				try {
					const parsed = JSON.parse(stream.slice(start)) as { error?: string };
					if (parsed.error) throw new Error(parsed.error);
				} catch (inner) {
					if (inner instanceof Error && inner.message !== "Unexpected token") {
						if (!inner.message.includes("JSON")) throw inner;
					}
				}
			}
		}
		throw new Error(
			execErr.message || "调用 project_docs_cli.py 失败，请检查网络连接与登录状态",
		);
	}
}

export const createProjectDocsRouter = () => {
	return router({
		listSpaces: publicProcedure
			.input(z.object({ forceRefresh: z.boolean().optional() }).optional())
			.query(async ({ input }) => {
				const cliAvailable = findCliPath() !== null;
				if (!cliAvailable) {
					return {
						spaces: [] as ProjectDocsSpace[],
						cliAvailable: false,
						appUrl: APP_BASE_URL,
						error: "未找到 project_docs_cli.py，请先安装 project-html-docs skill",
					};
				}
				if (
					!input?.forceRefresh &&
					spacesCache &&
					spacesCache.expiresAt > Date.now()
				) {
					return {
						spaces: spacesCache.data,
						cliAvailable: true,
						appUrl: APP_BASE_URL,
						error: null,
					};
				}
				try {
					const res = await runCli(["list-spaces"]);
					const rawSpaces = Array.isArray(res.spaces) ? res.spaces : [];
					const spaces = rawSpaces
						.map((item) => spaceSchema.safeParse(item))
						.filter((r) => r.success)
						.map((r) => r.data);
					spacesCache = { data: spaces, expiresAt: Date.now() + LIST_TTL_MS };
					return {
						spaces,
						cliAvailable: true,
						appUrl: APP_BASE_URL,
						error: null,
					};
				} catch (err) {
					return {
						spaces: spacesCache?.data ?? [],
						cliAvailable: true,
						appUrl: APP_BASE_URL,
						error: err instanceof Error ? err.message : String(err),
					};
				}
			}),

		listDocs: publicProcedure
			.input(
				z
					.object({
						space: z.string().optional(),
						query: z.string().optional(),
						forceRefresh: z.boolean().optional(),
					})
					.optional(),
			)
			.query(async ({ input }) => {
				const space = input?.space?.trim() || undefined;
				const query = input?.query?.trim() || undefined;
				const cacheKey = JSON.stringify([space ?? "", query ?? ""]);
				const cached = docsCache.get(cacheKey);
				if (
					!input?.forceRefresh &&
					cached &&
					cached.expiresAt > Date.now()
				) {
					return { documents: cached.data, error: null };
				}
				try {
					const args = ["list-docs"];
					if (space) args.push("--space", space);
					if (query) args.push("--query", query);
					const res = await runCli(args);
					const rawDocs = Array.isArray(res.documents) ? res.documents : [];
					const documents = rawDocs
						.map((item) => docItemSchema.safeParse(item))
						.filter((r) => r.success)
						.map((r) => r.data)
						.sort(
							(a, b) =>
								Date.parse(b.updatedAt || "0") - Date.parse(a.updatedAt || "0"),
						);
					docsCache.set(cacheKey, {
						data: documents,
						expiresAt: Date.now() + LIST_TTL_MS,
					});
					return { documents, error: null };
				} catch (err) {
					return {
						documents: cached?.data ?? [],
						error: err instanceof Error ? err.message : String(err),
					};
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
				const cached = htmlCache.get(input.documentId);
				if (
					!input.forceRefresh &&
					cached &&
					cached.expiresAt > Date.now() &&
					(!input.updatedAt || cached.updatedAt === input.updatedAt)
				) {
					return {
						html: cached.html,
						document: cached.document,
						error: null,
					};
				}
				const tmpFile = join(
					tmpdir(),
					`paradev-project-doc-${input.documentId}-${Date.now()}.html`,
				);
				try {
					const res = await runCli([
						"download",
						input.documentId,
						"--output",
						tmpFile,
					]);
					const html = await readFile(tmpFile, "utf8");
					const rawDoc = (res.document ?? {}) as Record<string, unknown>;
					const docInfo = {
						id: String(rawDoc.id ?? input.documentId),
						name: String(rawDoc.name ?? "Untitled"),
						projectId: String(rawDoc.project_id ?? ""),
						projectName: String(rawDoc.project_name ?? ""),
						fileSize: Number(rawDoc.file_size ?? 0),
						updatedAt: String(rawDoc.updated_at ?? input.updatedAt ?? ""),
						previewUrl: String(
							rawDoc.preview_url ?? `${APP_BASE_URL}/view/${input.documentId}`,
						),
						workspaceUrl: String(
							rawDoc.workspace_preview_url ??
								`${APP_BASE_URL}?doc=${input.documentId}`,
						),
					};
					htmlCache.set(input.documentId, {
						html,
						updatedAt: docInfo.updatedAt,
						document: docInfo,
						expiresAt: Date.now() + HTML_TTL_MS,
					});
					return { html, document: docInfo, error: null };
				} catch (err) {
					return {
						html: cached?.html ?? null,
						document: cached?.document ?? null,
						error: err instanceof Error ? err.message : String(err),
					};
				} finally {
					await rm(tmpFile, { force: true }).catch(() => undefined);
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
				const args = ["share", "--document", input.documentId];
				if (input.membersOnly) args.push("--members-only");
				const res = await runCli(args);
				const url = typeof res.url === "string" ? res.url : "";
				const shareId = typeof res.shareId === "string" ? res.shareId : "";
				if (!url) throw new Error("未返回分享链接");
				return { url, shareId };
			}),

		ensureSpace: publicProcedure
			.input(
				z.object({
					name: z.string().min(1),
					description: z.string().optional(),
				}),
			)
			.mutation(async ({ input }) => {
				const args = ["ensure-space", "--name", input.name.trim()];
				if (input.description?.trim()) {
					args.push("--description", input.description.trim());
				}
				const res = await runCli(args);
				invalidateListCaches();
				return res;
			}),

		pickHtmlFile: publicProcedure.mutation(async ({ ctx }) => {
			const win = ctx.senderWindow;
			const result = win
				? await dialog.showOpenDialog(win, {
						title: "选择要上传的 HTML 文件",
						properties: ["openFile"],
						filters: [{ name: "HTML Files", extensions: ["html", "htm"] }],
					})
				: await dialog.showOpenDialog({
						title: "选择要上传的 HTML 文件",
						properties: ["openFile"],
						filters: [{ name: "HTML Files", extensions: ["html", "htm"] }],
					});
			if (result.canceled || result.filePaths.length === 0) {
				return { canceled: true as const, path: null };
			}
			return { canceled: false as const, path: result.filePaths[0] ?? null };
		}),

		uploadFile: publicProcedure
			.input(
				z.object({
					space: z.string().min(1),
					filePath: z.string().min(1),
					title: z.string().optional(),
				}),
			)
			.mutation(async ({ input }) => {
				const args = [
					"upload",
					"--space",
					input.space.trim(),
					"--file",
					input.filePath.trim(),
				];
				if (input.title?.trim()) {
					args.push("--title", input.title.trim());
				}
				const res = await runCli(args, 120_000);
				invalidateListCaches();
				const doc = (res.document ?? {}) as Record<string, unknown>;
				if (typeof doc.id === "string") {
					htmlCache.delete(doc.id);
				}
				return {
					action: String(res.action ?? "uploaded"),
					documentId: String(doc.id ?? ""),
					name: String(doc.name ?? ""),
					previewUrl: String(doc.preview_url ?? ""),
					check: res.check as
						| { passed: boolean; errors: number; warnings: number }
						| undefined,
				};
			}),

		login: publicProcedure.mutation(async () => {
			const res = await runCli(["login"], 330_000);
			invalidateListCaches();
			return res;
		}),

		openExternal: publicProcedure
			.input(z.object({ url: z.string().url() }))
			.mutation(async ({ input }) => {
				await shell.openExternal(input.url);
				return { ok: true };
			}),
	});
};
