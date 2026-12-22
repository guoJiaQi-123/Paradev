import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { shell } from "electron";
import { SharedAuthProvider } from "./shared-auth";

/**
 * One long-lived MCP client for the Miaoda project-docs app, talking HTTP
 * directly. It replaces spawning python → node → mcp-remote per request
 * (~1.4 s of process start and handshake each time) and survives multi-MB
 * documents that made mcp-remote exit.
 */
export const MCP_URL = "https://bytedance.feishuapp.com/mcp/app_17ht39p2fw7";

const AUTH_PREFIX = join(
	process.env.MCP_REMOTE_CONFIG_DIR || join(homedir(), ".mcp-auth"),
	"mcp-remote-v1",
	createHash("md5").update(MCP_URL).digest("hex"),
);
const LOGIN_TIMEOUT_MS = 5 * 60_000;

export class NeedsLoginError extends Error {
	constructor() {
		super("未登录飞书或登录已过期，请点「飞书 OAuth 登录」");
	}
}

const provider = new SharedAuthProvider(AUTH_PREFIX);
let connecting: Promise<Client> | null = null;

async function openClient(transport: StreamableHTTPClientTransport) {
	const client = new Client({ name: "paradev-project-docs", version: "1.0.0" });
	await client.connect(transport);
	return client;
}

function newTransport() {
	return new StreamableHTTPClientTransport(new URL(MCP_URL), {
		authProvider: provider,
		fetch: provider.fetch,
	});
}

async function friendlyError(err: unknown): Promise<Error> {
	if (err instanceof NeedsLoginError) return err;
	if (err instanceof UnauthorizedError) {
		// A login the server refused is gone from disk; one still there was only unreachable.
		return (await provider.tokens())
			? new Error("飞书登录续期没有成功，请稍后点刷新重试")
			: new NeedsLoginError();
	}
	const message = err instanceof Error ? err.message : String(err);
	if (
		/fetch failed|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|network/i.test(message)
	) {
		return new Error(`连不上妙搭项目文档台，请检查网络：${message}`);
	}
	return err instanceof Error ? err : new Error(message);
}

function getClient(): Promise<Client> {
	connecting ??= (async () => {
		// Without a token the server would only answer 401; skip that round trip.
		if (!(await provider.tokens())) throw new NeedsLoginError();
		return openClient(newTransport());
	})().catch(async (err) => {
		connecting = null;
		throw await friendlyError(err);
	});
	return connecting;
}

/** Warm the connection so the first page visit skips the handshake. Never prompts a login. */
export function prewarm() {
	getClient().catch(() => undefined);
}

/** Call `project_docs_<tool>` and return its structured result. */
export async function callTool(
	tool: string,
	args: Record<string, unknown>,
	timeoutMs = 60_000,
): Promise<Record<string, unknown>> {
	const client = await getClient();
	let result: Awaited<ReturnType<Client["callTool"]>>;
	try {
		result = await client.callTool(
			{ name: `project_docs_${tool}`, arguments: args },
			undefined,
			{ timeout: timeoutMs },
		);
	} catch (err) {
		// The server keeps no session, so a fresh client next time is always safe.
		connecting = null;
		throw await friendlyError(err);
	}
	const blocks = Array.isArray(result.content) ? result.content : [];
	const text = blocks
		.filter((b): b is { type: "text"; text: string } => b?.type === "text")
		.map((b) => b.text)
		.join("\n");
	if (result.isError) throw new Error(text || `妙搭工具 ${tool} 执行失败`);
	if (result.structuredContent)
		return result.structuredContent as Record<string, unknown>;
	try {
		return JSON.parse(text) as Record<string, unknown>;
	} catch {
		throw new Error(`妙搭工具 ${tool} 没有返回 JSON`);
	}
}

function listenForCode(redirect: URL) {
	let settle:
		| { resolve: (code: string) => void; reject: (err: Error) => void }
		| undefined;
	const code = new Promise<string>((resolve, reject) => {
		settle = { resolve, reject };
	});
	// Only awaited when the browser flow actually runs.
	code.catch(() => undefined);
	const server = createServer((req, res) => {
		const url = new URL(req.url ?? "/", redirect);
		if (url.pathname !== redirect.pathname) {
			res.writeHead(404).end();
			return;
		}
		const value = url.searchParams.get("code");
		res
			.writeHead(200, { "content-type": "text/html; charset=utf-8" })
			.end(
				value
					? "<p>飞书登录完成，可以回到 Paradev 了。</p>"
					: "<p>飞书授权没有完成，请回到 Paradev 重试。</p>",
			);
		if (value) settle?.resolve(value);
		else
			settle?.reject(
				new Error(
					`飞书授权失败：${url.searchParams.get("error") ?? "未返回授权码"}`,
				),
			);
	});
	const timer = setTimeout(
		() => settle?.reject(new Error("5 分钟内没有完成飞书授权，请重试")),
		LOGIN_TIMEOUT_MS,
	);
	const ready = new Promise<void>((resolve, reject) => {
		server.once("error", (err: NodeJS.ErrnoException) =>
			reject(
				err.code === "EADDRINUSE"
					? new Error(
							`登录回调端口 ${redirect.port} 被占用，可能另一个登录流程还没结束`,
						)
					: err,
			),
		);
		server.listen(Number(redirect.port), "127.0.0.1", resolve);
	});
	return {
		ready,
		code,
		close: () => {
			clearTimeout(timer);
			server.close();
		},
	};
}

/** Interactive Feishu OAuth: opens the browser only when the stored token can't be used or refreshed. */
export async function login(): Promise<Record<string, unknown>> {
	await provider.clientInformation();
	const callback = listenForCode(new URL(provider.redirectUrl));
	try {
		await callback.ready;
		provider.onRedirect = (url) => void shell.openExternal(url.toString());
		connecting = null;
		const transport = newTransport();
		try {
			connecting = openClient(transport);
			await connecting;
		} catch (err) {
			connecting = null;
			if (!(err instanceof UnauthorizedError)) throw await friendlyError(err);
			await transport.finishAuth(await callback.code);
		}
		return await callTool("session", {});
	} finally {
		provider.onRedirect = null;
		callback.close();
	}
}
