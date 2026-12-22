import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type {
	OAuthClientProvider,
	OAuthDiscoveryState,
} from "@modelcontextprotocol/sdk/client/auth.js";
import type {
	OAuthClientInformationMixed,
	OAuthClientMetadata,
	OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import type { FetchLike } from "@modelcontextprotocol/sdk/shared/transport.js";

const DEFAULT_REDIRECT = "http://localhost:20631/oauth/callback";
const LEASE_MS = 30_000;
const LEASE_POLL_MS = 100;
const EXPIRY_MARGIN_MS = 60_000;

type StoredTokens = OAuthTokens & { expires_at?: number };
interface Lease {
	pid: number;
	nonce: string;
	at: number;
}

async function readJson<T>(file: string): Promise<T | undefined> {
	try {
		return JSON.parse(await readFile(file, "utf8")) as T;
	} catch {
		return undefined;
	}
}

async function writeJson(file: string, value: unknown) {
	await mkdir(dirname(file), { recursive: true, mode: 0o700 });
	const tmp = `${file}.${randomUUID()}.tmp`;
	await writeFile(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
	await rename(tmp, file);
}

function isAlive(pid: number) {
	try {
		process.kill(pid, 0);
		return true;
	} catch (err) {
		return (err as NodeJS.ErrnoException).code === "EPERM";
	}
}

function isFresh(tokens: StoredTokens) {
	return (
		tokens.expires_at !== undefined &&
		Date.now() < tokens.expires_at - EXPIRY_MARGIN_MS
	);
}

/**
 * The token store mcp-remote (used by the project-html-docs skill) keeps, in
 * its own format, so one Feishu login serves both Paradev and agents.
 *
 * The server accepts a refresh token once and ends the login when it comes
 * back, so every use of one goes through `fetch` and mcp-remote's lease file.
 */
export class SharedAuthProvider implements OAuthClientProvider {
	/** Set only while the user is logging in; background calls never open a browser. */
	onRedirect: ((url: URL) => void) | null = null;
	private redirect = DEFAULT_REDIRECT;
	private verifier = "";
	private discovery: OAuthDiscoveryState | undefined;
	private readonly tokensFile: string;
	private readonly clientFile: string;
	private readonly leaseFile: string;
	private readonly onDisk = new Set<string>();
	private readonly refused = new Set<string>();

	constructor(prefix: string) {
		this.tokensFile = `${prefix}_tokens.json`;
		this.clientFile = `${prefix}_client_info.json`;
		this.leaseFile = `${prefix}_refresh_in_progress.json`;
	}

	get redirectUrl() {
		return this.redirect;
	}

	get clientMetadata(): OAuthClientMetadata {
		return {
			client_name: "Paradev Project Docs",
			redirect_uris: [this.redirect],
			grant_types: ["authorization_code", "refresh_token"],
			response_types: ["code"],
			token_endpoint_auth_method: "none",
		};
	}

	async clientInformation() {
		const info = await readJson<
			OAuthClientInformationMixed & { redirect_uris?: string[] }
		>(this.clientFile);
		// Reuse the port the client was registered with; the callback must match it.
		if (info?.redirect_uris?.[0]) this.redirect = info.redirect_uris[0];
		return info;
	}

	saveClientInformation(info: OAuthClientInformationMixed) {
		return writeJson(this.clientFile, info);
	}

	// Read on every request: mcp-remote may have refreshed the token meanwhile.
	tokens() {
		return readJson<StoredTokens>(this.tokensFile);
	}

	async saveTokens(tokens: OAuthTokens) {
		// `redeem` saved these already; by now the file may hold newer ones.
		if (tokens.refresh_token && this.onDisk.has(tokens.refresh_token)) return;
		await this.store(tokens);
	}

	async invalidateCredentials(
		scope: "all" | "client" | "tokens" | "verifier" | "discovery",
	) {
		if (scope !== "all" && scope !== "tokens") return;
		const stored = await this.tokens();
		if (stored?.refresh_token && this.refused.has(stored.refresh_token)) {
			await rm(this.tokensFile, { force: true });
		}
	}

	redirectToAuthorization(url: URL) {
		this.onRedirect?.(url);
	}

	saveCodeVerifier(verifier: string) {
		this.verifier = verifier;
	}

	codeVerifier() {
		return this.verifier;
	}

	saveDiscoveryState(state: OAuthDiscoveryState) {
		this.discovery = state;
	}

	discoveryState() {
		return this.discovery;
	}

	/** Give this to the transport: the SDK refreshes on every 401 by itself, several at once. */
	fetch: FetchLike = (url, init) => {
		const body = init?.body;
		if (
			!(body instanceof URLSearchParams) ||
			body.get("grant_type") !== "refresh_token"
		)
			return fetch(url, init);
		return this.redeem(body.get("refresh_token") ?? "", (refreshToken) => {
			const params = new URLSearchParams(body);
			params.set("refresh_token", refreshToken);
			return fetch(url, { ...init, body: params });
		});
	};

	private async redeem(
		requested: string,
		send: (refreshToken: string) => Promise<Response>,
	): Promise<Response> {
		const nonce = await this.takeLease();
		try {
			const stored = await this.tokens();
			if (stored && stored.refresh_token !== requested && isFresh(stored)) {
				const { expires_at = 0, ...tokens } = stored;
				if (tokens.refresh_token) this.onDisk.add(tokens.refresh_token);
				return Response.json({
					...tokens,
					expires_in: Math.floor((expires_at - Date.now()) / 1000),
				});
			}
			const refreshToken = stored?.refresh_token ?? requested;
			const response = await send(refreshToken);
			const answer = (await response
				.clone()
				.json()
				.catch(() => ({}))) as Partial<OAuthTokens> & { error?: string };
			if (response.ok && answer.access_token) {
				const { expires_at: _, ...kept } = stored ?? {};
				await this.store({
					...kept,
					refresh_token: refreshToken,
					...answer,
				} as OAuthTokens);
			} else if (answer.error === "invalid_grant") {
				this.refused.add(refreshToken);
			}
			return response;
		} finally {
			await this.releaseLease(nonce);
		}
	}

	private async store(tokens: OAuthTokens) {
		await writeJson(this.tokensFile, {
			...tokens,
			expires_at: tokens.expires_in
				? Date.now() + tokens.expires_in * 1000
				: undefined,
		});
		if (tokens.refresh_token) this.onDisk.add(tokens.refresh_token);
	}

	private async takeLease(): Promise<string> {
		const lease: Lease = {
			pid: process.pid,
			nonce: randomUUID(),
			at: Date.now(),
		};
		await mkdir(dirname(this.leaseFile), { recursive: true, mode: 0o700 });
		for (;;) {
			try {
				await writeFile(
					this.leaseFile,
					JSON.stringify({ ...lease, at: Date.now() }),
					{ mode: 0o600, flag: "wx" },
				);
				return lease.nonce;
			} catch (err) {
				if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
			}
			const held = await readJson<Lease>(this.leaseFile);
			// Unreadable means it is being written or was just released: look again.
			if (held && (Date.now() - held.at >= LEASE_MS || !isAlive(held.pid))) {
				await rm(this.leaseFile, { force: true });
			} else {
				await sleep(LEASE_POLL_MS);
			}
		}
	}

	private async releaseLease(nonce: string) {
		if ((await readJson<Lease>(this.leaseFile))?.nonce === nonce) {
			await rm(this.leaseFile, { force: true });
		}
	}
}
