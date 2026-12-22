import { afterEach, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SharedAuthProvider } from "./shared-auth";

let stop: (() => void) | undefined;
afterEach(() => stop?.());

/** An MCP server behind a login that ends when a refresh token comes back a second time. */
function rotatingServer() {
	let generation = 1;
	let ended = false;
	const spent: string[] = [];
	const server = Bun.serve({
		port: 0,
		async fetch(req) {
			const url = new URL(req.url);
			if (url.pathname.startsWith("/.well-known/oauth-protected-resource"))
				return Response.json({
					resource: `${url.origin}/mcp`,
					authorization_servers: [url.origin],
				});
			if (url.pathname.startsWith("/.well-known/"))
				return Response.json({
					issuer: url.origin,
					authorization_endpoint: `${url.origin}/authorize`,
					token_endpoint: `${url.origin}/token`,
					response_types_supported: ["code"],
					code_challenge_methods_supported: ["S256"],
				});
			if (url.pathname === "/token") {
				const token = new URLSearchParams(await req.text()).get(
					"refresh_token",
				);
				spent.push(token ?? "");
				if (token !== `refresh-${generation}`) ended = true;
				if (ended)
					return Response.json(
						{
							error: "invalid_grant",
							error_description: "refresh token is invalid or expired",
						},
						{ status: 400 },
					);
				generation++;
				return Response.json({
					access_token: `access-${generation}`,
					refresh_token: `refresh-${generation}`,
					token_type: "Bearer",
					expires_in: 7200,
				});
			}
			if (req.method !== "POST") return new Response(null, { status: 405 });
			if (req.headers.get("authorization") !== `Bearer access-${generation}`)
				return new Response(null, { status: 401 });
			const message = (await req.json()) as { id?: number; method: string };
			if (message.id === undefined) return new Response(null, { status: 202 });
			return Response.json({
				jsonrpc: "2.0",
				id: message.id,
				result:
					message.method === "initialize"
						? {
								protocolVersion: "2025-06-18",
								capabilities: { tools: {} },
								serverInfo: { name: "docs", version: "1" },
							}
						: { content: [{ type: "text", text: "ok" }] },
			});
		},
	});
	stop = () => server.stop(true);
	return {
		url: new URL(`http://localhost:${server.port}/mcp`),
		spent,
		/** The access token everyone holds stops working, as it does after two hours. */
		expireAccess: () => {
			generation++;
			return `refresh-${generation}`;
		},
	};
}

async function storedLogin(refreshToken: string) {
	const dir = await mkdtemp(join(tmpdir(), "shared-auth-"));
	const prefix = join(dir, "login");
	const save = (token: string) =>
		writeFile(
			`${prefix}_tokens.json`,
			JSON.stringify({
				access_token: "access-1",
				refresh_token: token,
				token_type: "Bearer",
				expires_at: Date.now() - 1,
			}),
		);
	await save(refreshToken);
	await writeFile(
		`${prefix}_client_info.json`,
		JSON.stringify({ client_id: "cli" }),
	);
	return { dir, prefix, save };
}

async function connect(url: URL, provider: SharedAuthProvider) {
	const client = new Client({ name: "test", version: "1" });
	await client.connect(
		new StreamableHTTPClientTransport(url, {
			authProvider: provider,
			fetch: provider.fetch,
		}),
	);
	return client;
}

test("requests that meet an expired token together renew the login once", async () => {
	const server = rotatingServer();
	const login = await storedLogin("refresh-1");
	const app = await connect(server.url, new SharedAuthProvider(login.prefix));
	const agent = await connect(server.url, new SharedAuthProvider(login.prefix));
	server.spent.length = 0;
	await login.save(server.expireAccess());

	await Promise.all(
		[app, app, app, agent, agent].map((client) =>
			client.callTool({ name: "list", arguments: {} }),
		),
	);

	expect(new Set(server.spent).size).toBe(server.spent.length);
	const stored = JSON.parse(
		await readFile(`${login.prefix}_tokens.json`, "utf8"),
	);
	expect(stored.refresh_token).not.toBe(server.spent.at(-1));
	expect(await readdir(login.dir)).toHaveLength(2);
});

test("a login the server ended is dropped, so signing in opens the browser", async () => {
	const server = rotatingServer();
	server.expireAccess();
	const login = await storedLogin("refresh-1");
	const provider = new SharedAuthProvider(login.prefix);
	const opened: string[] = [];
	provider.onRedirect = (url) => opened.push(url.pathname);

	await expect(connect(server.url, provider)).rejects.toBeInstanceOf(
		UnauthorizedError,
	);

	expect(opened).toEqual(["/authorize"]);
	expect(await provider.tokens()).toBeUndefined();
});
