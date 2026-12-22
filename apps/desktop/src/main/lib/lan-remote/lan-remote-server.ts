import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import {
	createServer,
	request as httpRequest,
	type IncomingMessage,
	type Server,
	type ServerResponse,
} from "node:http";
import { request as httpsRequest } from "node:https";
import { hostname, networkInterfaces } from "node:os";
import { extname, join, normalize, resolve, sep } from "node:path";
import type { Duplex } from "node:stream";
import { settings } from "@superset/local-db";
import { WebSocket, WebSocketServer } from "ws";
import { loadToken } from "../../../lib/trpc/routers/auth/utils/auth-functions";
import { env as mainEnv } from "../../env.main";
import { getHostServiceCoordinator } from "../host-service-coordinator";
import { localDb } from "../local-db";

const DEFAULT_PORT = 43880;
const GATE_COOKIE_NAME = "paradev_lan_gate";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ACTIVE_SESSIONS = 32;
const PAIR_RATE_WINDOW_MS = 10 * 60 * 1000;
const PAIR_MAX_FAILURES = 8;
const PAIR_LOCKOUT_MS = 5 * 60 * 1000;

const HOP_BY_HOP_HEADERS = new Set([
	"connection",
	"keep-alive",
	"proxy-authenticate",
	"proxy-authorization",
	"te",
	"trailer",
	"transfer-encoding",
	"upgrade",
]);

const CONTENT_TYPES: Record<string, string> = {
	".css": "text/css; charset=utf-8",
	".html": "text/html; charset=utf-8",
	".ico": "image/x-icon",
	".js": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".png": "image/png",
	".riv": "application/octet-stream",
	".svg": "image/svg+xml",
	".ttf": "font/ttf",
	".woff": "font/woff",
	".woff2": "font/woff2",
	".xml": "application/xml; charset=utf-8",
};

export interface LanAddressOption {
	interfaceName: string;
	ip: string;
	url: string;
	pairUrl: string;
}

export interface LanRemoteStatus {
	running: boolean;
	port: number;
	token: string;
	hostName: string;
	addresses: LanAddressOption[];
	primaryUrl: string | null;
	primaryPairUrl: string | null;
	connectedClients: number;
	hostConnected: boolean;
	relayExposed: boolean;
	mobileBundleReady: boolean;
	error: string | null;
}

interface PairAttemptRecord {
	failures: number;
	firstFailureAt: number;
	lockedUntil: number;
}

export interface LanRemoteServerDeps {
	getConnections: () => Array<{
		port: number;
		secret: string;
		machineId: string;
	}>;
	restartAllHosts: (config: {
		authToken: string;
		cloudApiUrl: string;
	}) => Promise<number>;
	isRelayExposedInDb: () => boolean;
	setRelayExposedInDb: (enabled: boolean) => void;
	loadDesktopToken: () => Promise<{ token: string | null }>;
	/** A one-time token that signs the paired phone in as this desktop. */
	mintSignInToken: () => Promise<string | null>;
	bundleDir?: string | null;
}

function defaultFindMobileBundleDir(): string | null {
	const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string })
		.resourcesPath;
	const candidates = [
		...(resourcesPath
			? [
					join(resourcesPath, "resources", "lan-web"),
					join(resourcesPath, "lan-web"),
				]
			: []),
		resolve(process.cwd(), "../mobile/dist/lan-web"),
		resolve(process.cwd(), "apps/mobile/dist/lan-web"),
		resolve(__dirname, "../../../../apps/mobile/dist/lan-web"),
		resolve(__dirname, "../../../mobile/dist/lan-web"),
	];
	for (const dir of candidates) {
		if (existsSync(join(dir, "index.html"))) return dir;
	}
	return null;
}

const defaultDeps: LanRemoteServerDeps = {
	getConnections: () => getHostServiceCoordinator().getConnections(),
	restartAllHosts: (config) => getHostServiceCoordinator().restartAll(config),
	isRelayExposedInDb: () => {
		try {
			const row = localDb.select().from(settings).get();
			return row?.exposeHostServiceViaRelay === true;
		} catch {
			return false;
		}
	},
	setRelayExposedInDb: (enabled: boolean) => {
		localDb
			.insert(settings)
			.values({ id: 1, exposeHostServiceViaRelay: enabled })
			.onConflictDoUpdate({
				target: settings.id,
				set: { exposeHostServiceViaRelay: enabled },
			})
			.run();
	},
	loadDesktopToken: () => loadToken(),
	mintSignInToken: async () => {
		const { token } = await loadToken();
		if (!token) return null;
		const res = await fetch(
			new URL("/api/auth/one-time-token/generate", getUpstreamOrigin("api")),
			{ headers: { authorization: `Bearer ${token}` } },
		);
		if (!res.ok) return null;
		return ((await res.json()) as { token?: string }).token ?? null;
	},
};

function listLanInterfaces(): Array<{ interfaceName: string; ip: string }> {
	const ifaces = networkInterfaces();
	const results: Array<{ interfaceName: string; ip: string; rank: number }> =
		[];
	for (const [name, addrs] of Object.entries(ifaces)) {
		if (!addrs) continue;
		for (const addr of addrs) {
			if (addr.family !== "IPv4" || addr.internal) continue;
			if (addr.address.startsWith("169.254.")) continue;
			// Skip OrbStack/Docker VM bridge interfaces; prefer CorpLink utun when
			// en0 is an office CGNAT 100.64/10 address, otherwise prefer en0 LAN.
			if (name.startsWith("bridge")) continue;
			const isOfficeCgnat = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(
				addr.address,
			);
			const rank = name.startsWith("utun")
				? 1
				: name === "en0"
					? isOfficeCgnat
						? 2
						: 0
					: name.startsWith("en")
						? 3
						: 5;
			results.push({ interfaceName: name, ip: addr.address, rank });
		}
	}
	results.sort((a, b) => a.rank - b.rank || a.ip.localeCompare(b.ip));
	return results.map(({ interfaceName, ip }) => ({ interfaceName, ip }));
}

function parseCookies(header: string | undefined): Record<string, string> {
	const out: Record<string, string> = {};
	if (!header) return out;
	for (const part of header.split(";")) {
		const idx = part.indexOf("=");
		if (idx <= 0) continue;
		const key = part.slice(0, idx).trim();
		const val = part.slice(idx + 1).trim();
		if (!key) continue;
		try {
			out[key] = decodeURIComponent(val);
		} catch {
			out[key] = val;
		}
	}
	return out;
}

function stripGateCookieFromHeader(
	cookieHeader: string | undefined,
	addSecurePrefix: boolean,
): string | undefined {
	if (!cookieHeader) return undefined;
	const kept: string[] = [];
	for (const part of cookieHeader.split(";")) {
		const trimmed = part.trim();
		if (!trimmed) continue;
		const eq = trimmed.indexOf("=");
		const name = eq > 0 ? trimmed.slice(0, eq).trim() : trimmed;
		if (name === GATE_COOKIE_NAME) continue;
		if (
			addSecurePrefix &&
			eq > 0 &&
			name.startsWith("better-auth.") &&
			!cookieHeader.includes(`__Secure-${name}=`)
		) {
			kept.push(`__Secure-${trimmed}`);
		}
		kept.push(trimmed);
	}
	return kept.length > 0 ? kept.join("; ") : undefined;
}

function stripHopByHop<T extends Record<string, unknown>>(headers: T): T {
	const clone = { ...headers } as Record<string, unknown>;
	const connHeader = clone.connection;
	if (typeof connHeader === "string") {
		for (const token of connHeader.split(",")) {
			const k = token.trim().toLowerCase();
			if (k) delete clone[k];
		}
	}
	for (const key of Object.keys(clone)) {
		if (HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
			delete clone[key];
		}
	}
	return clone as T;
}

function truncateCloseReasonUtf8(reason?: Buffer): string {
	if (!reason || reason.byteLength === 0) return "";
	if (reason.byteLength <= 120) return reason.toString("utf8");
	// Slice cleanly on UTF-8 character boundary <= 120 bytes (RFC 6455 limit is 123 bytes).
	let end = 120;
	while (end > 0 && ((reason[end] ?? 0) & 0xc0) === 0x80) {
		end--;
	}
	return reason.subarray(0, end).toString("utf8");
}

function safeEqual(a: string, b: string): boolean {
	const ab = Buffer.from(a);
	const bb = Buffer.from(b);
	if (ab.length !== bb.length) return false;
	return timingSafeEqual(ab, bb);
}

function escapeHtml(text: string): string {
	return text.replace(
		/[&<>"']/g,
		(ch) =>
			({
				"&": "&amp;",
				"<": "&lt;",
				">": "&gt;",
				'"': "&quot;",
				"'": "&#39;",
			})[ch] ?? ch,
	);
}

function renderGateHtml(error?: string): string {
	return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1" />
<meta name="referrer" content="no-referrer" />
<title>Paradev 局域网配对</title>
<style>
  body { margin:0; background:#0b0c0f; color:#eceef2; font-family:-apple-system,BlinkMacSystemFont,sans-serif; display:flex; align-items:center; justify-content:center; min-height:100dvh; padding:20px; box-sizing:border-box; }
  .box { width:100%; max-width:360px; background:#15171d; border:1px solid rgba(255,255,255,.1); border-radius:14px; padding:20px; }
  h1 { margin:0 0 8px; font-size:18px; }
  p { margin:0 0 14px; font-size:13px; color:#8b91a0; line-height:1.5; }
  input { width:100%; box-sizing:border-box; padding:10px 12px; border-radius:10px; border:1px solid rgba(255,255,255,.12); background:#1d2029; color:#fff; font-family:ui-monospace,monospace; font-size:14px; margin-bottom:12px; }
  button { width:100%; padding:10px; border:none; border-radius:10px; background:#3b82f6; color:#fff; font-size:14px; font-weight:600; cursor:pointer; }
  .err { color:#fca5a5; font-size:12px; margin-bottom:10px; }
</style>
</head>
<body>
  <div class="box">
    <h1>Paradev 手机远程连接</h1>
    <p>请扫描桌面端二维码，或输入配对口令进入官方手机界面。</p>
    ${error ? `<div class="err">${escapeHtml(error)}</div>` : ""}
    <form method="POST" action="/lan-pair">
      <input name="token" type="password" placeholder="输入配对口令..." autocomplete="off" required />
      <button type="submit">连接并自动登录</button>
    </form>
  </div>
</body>
</html>`;
}

async function readFormOrQueryToken(
	req: IncomingMessage,
	url: URL,
): Promise<string> {
	if ((req.method ?? "GET").toUpperCase() === "POST") {
		const chunks: Buffer[] = [];
		let size = 0;
		for await (const chunk of req) {
			const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
			size += buf.length;
			if (size > 16 * 1024) break;
			chunks.push(buf);
		}
		const body = Buffer.concat(chunks).toString("utf8").trim();
		const contentType = req.headers["content-type"] ?? "";
		if (contentType.includes("application/json")) {
			try {
				const parsed = JSON.parse(body) as { token?: unknown };
				return typeof parsed.token === "string" ? parsed.token.trim() : "";
			} catch {
				return "";
			}
		}
		return (new URLSearchParams(body).get("token") ?? "").trim();
	}
	return (url.searchParams.get("token") ?? "").trim();
}

function getUpstreamOrigin(kind: "api" | "relay" | "realtime"): URL {
	if (kind === "api") {
		return new URL(mainEnv.NEXT_PUBLIC_API_URL || "http://localhost:3001");
	}
	if (kind === "relay") {
		return new URL(mainEnv.RELAY_URL || "http://localhost:3013");
	}
	return new URL(mainEnv.REALTIME_URL || "http://localhost:3018");
}

function isSameHostOrigin(
	originHeader: string | undefined,
	hostHeader: string | undefined,
): boolean {
	if (!originHeader || !hostHeader) return false;
	try {
		return (
			new URL(originHeader).host.toLowerCase() === hostHeader.toLowerCase()
		);
	} catch {
		return false;
	}
}

function isProxiedPathname(pathname: string): boolean {
	return (
		pathname === "/api" ||
		pathname.startsWith("/api/") ||
		pathname === "/relay" ||
		pathname.startsWith("/relay/") ||
		pathname === "/realtime" ||
		pathname.startsWith("/realtime/")
	);
}

export class LanRemoteServer {
	private server: Server | null = null;
	private wss: WebSocketServer | null = null;
	private startPromise: Promise<LanRemoteStatus> | null = null;
	private port = DEFAULT_PORT;
	private token = randomBytes(12).toString("base64url");
	private sessionTokens = new Map<string, number>();
	private pairAttempts = new Map<string, PairAttemptRecord>();
	private activeClients = new Set<WebSocket>();
	private lastError: string | null = null;
	private autoEnabledRelayExposure = false;
	private readonly deps: LanRemoteServerDeps;

	constructor(deps?: Partial<LanRemoteServerDeps>) {
		this.deps = { ...defaultDeps, ...deps };
	}

	private resolveBundleDir(): string | null {
		if (this.deps.bundleDir !== undefined) return this.deps.bundleDir;
		return defaultFindMobileBundleDir();
	}

	private async ensureHostExposedViaRelay(): Promise<void> {
		const alreadyExposed = this.deps.isRelayExposedInDb();
		if (!alreadyExposed) {
			this.deps.setRelayExposedInDb(true);
			this.autoEnabledRelayExposure = true;
		}
		if (!alreadyExposed || this.deps.getConnections().length === 0) {
			const { token } = await this.deps.loadDesktopToken();
			if (!token) return;
			await this.deps.restartAllHosts({
				authToken: token,
				cloudApiUrl: mainEnv.NEXT_PUBLIC_API_URL,
			});
		}
	}

	getStatus(): LanRemoteStatus {
		const running = Boolean(this.server?.listening);
		const ifaces = listLanInterfaces();
		const addresses: LanAddressOption[] = ifaces.map(
			({ interfaceName, ip }) => {
				const url = `http://${ip}:${this.port}`;
				return {
					interfaceName,
					ip,
					url,
					pairUrl: `${url}/lan-pair?token=${encodeURIComponent(this.token)}`,
				};
			},
		);
		const primary = addresses[0] ?? null;
		const hostConnected = this.deps.getConnections().length > 0;
		return {
			running,
			port: this.port,
			token: this.token,
			hostName: hostname(),
			addresses,
			primaryUrl: primary?.url ?? null,
			primaryPairUrl: primary?.pairUrl ?? null,
			connectedClients: this.activeClients.size,
			hostConnected,
			relayExposed: this.deps.isRelayExposedInDb(),
			mobileBundleReady: this.resolveBundleDir() !== null,
			error: this.lastError,
		};
	}

	rotateToken(): LanRemoteStatus {
		this.token = randomBytes(12).toString("base64url");
		this.sessionTokens.clear();
		this.pairAttempts.clear();
		for (const ws of this.activeClients) {
			try {
				ws.close(4001, "Token rotated");
			} catch {}
		}
		this.activeClients.clear();
		return this.getStatus();
	}

	async start(preferredPort?: number): Promise<LanRemoteStatus> {
		if (this.server?.listening) {
			return this.getStatus();
		}
		if (this.startPromise) {
			return this.startPromise;
		}
		const pending = this.startInternal(preferredPort).finally(() => {
			if (this.startPromise === pending) {
				this.startPromise = null;
			}
		});
		this.startPromise = pending;
		return pending;
	}

	private async startInternal(
		preferredPort?: number,
	): Promise<LanRemoteStatus> {
		this.lastError = null;
		const bundleDir = this.resolveBundleDir();
		if (!bundleDir) {
			this.lastError =
				"未找到 apps/mobile/dist/lan-web 构建产物，请在 apps/mobile 运行 bun run build:lan-web";
			return this.getStatus();
		}

		try {
			await this.ensureHostExposedViaRelay();
		} catch (err) {
			console.warn("[lan-remote] Failed to auto-enable relay exposure:", err);
		}

		const targetPort = preferredPort ?? this.port;

		const srv = createServer((req, res) => {
			void this.handleHttp(req, res, bundleDir).catch((err) => {
				console.error("[lan-remote] Request handling error:", err);
				if (!res.headersSent) {
					res.writeHead(502, { "content-type": "application/json" });
				}
				res.end(JSON.stringify({ error: "Gateway error" }));
			});
		});

		const wss = new WebSocketServer({ noServer: true });
		srv.on("upgrade", (req, socket, head) => {
			this.handleUpgrade(req, socket, head, wss);
		});

		const tryListen = (port: number) =>
			new Promise<number>((resolve, reject) => {
				const onError = (err: NodeJS.ErrnoException) => {
					srv.off("listening", onListening);
					reject(err);
				};
				const onListening = () => {
					srv.off("error", onError);
					const addr = srv.address();
					resolve(typeof addr === "object" && addr ? addr.port : port);
				};
				srv.once("error", onError);
				srv.once("listening", onListening);
				srv.listen(port, "0.0.0.0");
			});

		try {
			this.port = await tryListen(targetPort);
		} catch (err) {
			const code = (err as NodeJS.ErrnoException).code;
			if (code === "EADDRINUSE") {
				try {
					this.port = await tryListen(0);
				} catch (fallbackErr) {
					this.lastError =
						fallbackErr instanceof Error
							? fallbackErr.message
							: "Failed to start LAN server";
					wss.close();
					srv.close();
					throw fallbackErr;
				}
			} else {
				this.lastError =
					err instanceof Error ? err.message : "Failed to start LAN server";
				wss.close();
				srv.close();
				throw err;
			}
		}

		srv.on("error", (err) => {
			console.error("[lan-remote] Server error:", err);
			this.lastError = err.message;
		});

		this.server = srv;
		this.wss = wss;
		return this.getStatus();
	}

	async stop(): Promise<LanRemoteStatus> {
		if (this.startPromise) {
			await this.startPromise.catch(() => {});
		}
		for (const ws of this.activeClients) {
			try {
				ws.close(1001, "Server stopped");
			} catch {}
		}
		this.activeClients.clear();
		if (this.wss) {
			this.wss.close();
			this.wss = null;
		}
		if (this.server) {
			const srv = this.server;
			this.server = null;
			await new Promise<void>((resolve) => srv.close(() => resolve()));
		}
		if (this.autoEnabledRelayExposure) {
			this.autoEnabledRelayExposure = false;
			try {
				this.deps.setRelayExposedInDb(false);
				const { token } = await this.deps.loadDesktopToken();
				if (token) {
					await this.deps.restartAllHosts({
						authToken: token,
						cloudApiUrl: mainEnv.NEXT_PUBLIC_API_URL,
					});
				}
			} catch (err) {
				console.warn(
					"[lan-remote] Failed to restore relay exposure setting:",
					err,
				);
			}
		}
		return this.getStatus();
	}

	private hasValidSessionToken(token: string): boolean {
		const expiresAt = this.sessionTokens.get(token);
		if (expiresAt === undefined) return false;
		if (Date.now() > expiresAt) {
			this.sessionTokens.delete(token);
			return false;
		}
		return true;
	}

	private issueSessionToken(): string {
		const now = Date.now();
		for (const [tok, exp] of this.sessionTokens) {
			if (now > exp) this.sessionTokens.delete(tok);
		}
		while (this.sessionTokens.size >= MAX_ACTIVE_SESSIONS) {
			const oldest = this.sessionTokens.keys().next().value;
			if (!oldest) break;
			this.sessionTokens.delete(oldest);
		}
		const sessionToken = randomBytes(24).toString("base64url");
		this.sessionTokens.set(sessionToken, now + SESSION_TTL_MS);
		return sessionToken;
	}

	private checkPairRateLimit(ip: string): {
		allowed: boolean;
		retrySec: number;
	} {
		const now = Date.now();
		const rec = this.pairAttempts.get(ip);
		if (!rec) return { allowed: true, retrySec: 0 };
		if (rec.lockedUntil > now) {
			return {
				allowed: false,
				retrySec: Math.ceil((rec.lockedUntil - now) / 1000),
			};
		}
		if (now - rec.firstFailureAt > PAIR_RATE_WINDOW_MS) {
			this.pairAttempts.delete(ip);
		}
		return { allowed: true, retrySec: 0 };
	}

	private recordPairFailure(ip: string): void {
		const now = Date.now();
		const existing = this.pairAttempts.get(ip);
		if (!existing || now - existing.firstFailureAt > PAIR_RATE_WINDOW_MS) {
			if (this.pairAttempts.size >= 128) {
				const firstKey = this.pairAttempts.keys().next().value;
				if (firstKey) this.pairAttempts.delete(firstKey);
			}
			this.pairAttempts.set(ip, {
				failures: 1,
				firstFailureAt: now,
				lockedUntil: 0,
			});
			return;
		}
		existing.failures += 1;
		if (existing.failures >= PAIR_MAX_FAILURES) {
			existing.lockedUntil = now + PAIR_LOCKOUT_MS;
		}
	}

	private isGateAuthorized(req: IncomingMessage): boolean {
		const cookies = parseCookies(req.headers.cookie);
		const gateTok = cookies[GATE_COOKIE_NAME];
		if (gateTok && this.hasValidSessionToken(gateTok)) return true;

		const auth = req.headers.authorization;
		if (auth?.startsWith("Bearer ")) {
			const bearer = auth.slice(7).trim();
			if (safeEqual(bearer, this.token) || this.hasValidSessionToken(bearer)) {
				return true;
			}
		}
		return false;
	}

	private passesOriginCheck(
		req: IncomingMessage,
		requireForOriginlessBrowser: boolean,
	): boolean {
		const origin = req.headers.origin;
		if (origin) {
			return isSameHostOrigin(origin, req.headers.host);
		}
		if (!requireForOriginlessBrowser) return true;
		const auth = req.headers.authorization;
		if (auth?.startsWith("Bearer ")) {
			const bearer = auth.slice(7).trim();
			return safeEqual(bearer, this.token) || this.hasValidSessionToken(bearer);
		}
		return false;
	}

	private resolveWsTarget(
		rawUrl: string,
	): { targetUrl: string; isHttpsUpstream: boolean } | null {
		const url = new URL(rawUrl, "http://127.0.0.1");
		if (url.pathname === "/relay" || url.pathname.startsWith("/relay/")) {
			const upstream = getUpstreamOrigin("relay");
			const stripped = url.pathname.slice("/relay".length) || "/";
			const isHttpsUpstream = upstream.protocol === "https:";
			const wsProto = isHttpsUpstream ? "wss:" : "ws:";
			return {
				targetUrl: `${wsProto}//${upstream.host}${stripped}${url.search}`,
				isHttpsUpstream,
			};
		}
		if (url.pathname === "/realtime" || url.pathname.startsWith("/realtime/")) {
			const upstream = getUpstreamOrigin("realtime");
			const stripped = url.pathname.slice("/realtime".length) || "/";
			const isHttpsUpstream = upstream.protocol === "https:";
			const wsProto = isHttpsUpstream ? "wss:" : "ws:";
			return {
				targetUrl: `${wsProto}//${upstream.host}${stripped}${url.search}`,
				isHttpsUpstream,
			};
		}
		return null;
	}

	private handleUpgrade(
		req: IncomingMessage,
		socket: Duplex,
		head: Buffer,
		wss: WebSocketServer,
	): void {
		socket.on("error", () => {
			try {
				socket.destroy();
			} catch {}
		});

		if (!this.isGateAuthorized(req)) {
			socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
			socket.destroy();
			return;
		}
		if (!this.passesOriginCheck(req, true)) {
			socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
			socket.destroy();
			return;
		}

		const resolved = this.resolveWsTarget(req.url ?? "/");
		if (!resolved) {
			socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
			socket.destroy();
			return;
		}

		const upstreamHeaders: Record<string, string> = {};
		if (req.headers.authorization) {
			upstreamHeaders.Authorization = req.headers.authorization;
		}
		const cleanCookie = stripGateCookieFromHeader(
			req.headers.cookie,
			resolved.isHttpsUpstream,
		);
		if (cleanCookie) {
			upstreamHeaders.Cookie = cleanCookie;
		}

		wss.handleUpgrade(req, socket, head, (clientWs) => {
			this.activeClients.add(clientWs);
			const upstreamWs = new WebSocket(resolved.targetUrl, {
				headers: upstreamHeaders,
			});

			const pendingToUpstream: Array<{
				data: WebSocket.RawData;
				isBinary: boolean;
			}> = [];

			upstreamWs.on("open", () => {
				for (const item of pendingToUpstream.splice(0)) {
					if (upstreamWs.readyState === WebSocket.OPEN) {
						upstreamWs.send(item.data, { binary: item.isBinary });
					}
				}
			});
			upstreamWs.on("message", (data, isBinary) => {
				if (clientWs.readyState === WebSocket.OPEN) {
					clientWs.send(data, { binary: isBinary });
				}
			});
			clientWs.on("message", (data, isBinary) => {
				if (upstreamWs.readyState === WebSocket.OPEN) {
					upstreamWs.send(data, { binary: isBinary });
				} else if (upstreamWs.readyState === WebSocket.CONNECTING) {
					pendingToUpstream.push({ data, isBinary });
				}
			});

			let cleaned = false;
			const cleanup = (code?: number, reason?: Buffer) => {
				if (cleaned) return;
				cleaned = true;
				this.activeClients.delete(clientWs);
				const safeCode =
					code && code >= 1000 && code < 5000 && code !== 1005 && code !== 1006
						? code
						: 1000;
				const reasonStr = truncateCloseReasonUtf8(reason);
				try {
					if (
						upstreamWs.readyState === WebSocket.OPEN ||
						upstreamWs.readyState === WebSocket.CONNECTING
					) {
						upstreamWs.close(safeCode, reasonStr);
					}
				} catch {}
				try {
					if (
						clientWs.readyState === WebSocket.OPEN ||
						clientWs.readyState === WebSocket.CONNECTING
					) {
						clientWs.close(safeCode, reasonStr);
					}
				} catch {}
			};
			upstreamWs.on("close", (code, reason) => cleanup(code, reason));
			upstreamWs.on("error", () => cleanup());
			clientWs.on("close", (code, reason) => cleanup(code, reason));
			clientWs.on("error", () => cleanup());
		});
	}

	private async proxyHttp(
		req: IncomingMessage,
		res: ServerResponse,
		targetOrigin: URL,
		targetPath: string,
		isApiRoute: boolean,
	): Promise<void> {
		const isHttpsUpstream = targetOrigin.protocol === "https:";
		const headers = stripHopByHop({
			...req.headers,
			host: targetOrigin.host,
		}) as Record<string, string | string[] | undefined>;

		const cleanCookie = stripGateCookieFromHeader(
			req.headers.cookie,
			isHttpsUpstream,
		);
		if (cleanCookie) {
			headers.cookie = cleanCookie;
		} else {
			delete headers.cookie;
		}

		// After handleHttp verified the incoming Origin matches our own Host,
		// rewrite Origin/Referer to the trusted web/upstream origin so Better Auth
		// and API CORS accept any LAN/VPN/mDNS interface IP without wildcard holes.
		if (headers.origin) {
			headers.origin = mainEnv.NEXT_PUBLIC_WEB_URL || targetOrigin.origin;
			headers["x-forwarded-host"] = req.headers.host;
			headers["x-forwarded-proto"] = "http";
		}
		if (typeof headers.referer === "string") {
			headers.referer = `${mainEnv.NEXT_PUBLIC_WEB_URL || targetOrigin.origin}/`;
		}

		// Inherit the signed-in desktop user's session automatically when the
		// phone has not established its own user cookie or explicit Bearer token yet.
		const hasUserAuthCookie =
			typeof cleanCookie === "string" && cleanCookie.includes("session_token");
		const existingAuth = headers.authorization;
		const isGateBearerOnly =
			typeof existingAuth === "string" &&
			existingAuth.startsWith("Bearer ") &&
			(safeEqual(existingAuth.slice(7).trim(), this.token) ||
				this.hasValidSessionToken(existingAuth.slice(7).trim()));
		if (isGateBearerOnly) {
			delete headers.authorization;
		}
		if (isApiRoute && !hasUserAuthCookie && !headers.authorization) {
			const { token: desktopToken } = await this.deps
				.loadDesktopToken()
				.catch(() => ({ token: null }));
			if (desktopToken) {
				headers.authorization = `Bearer ${desktopToken}`;
			}
		}

		const requestFn = isHttpsUpstream ? httpsRequest : httpRequest;
		const upstreamReq = requestFn(
			{
				protocol: targetOrigin.protocol,
				hostname: targetOrigin.hostname,
				port: targetOrigin.port || (isHttpsUpstream ? 443 : 80),
				method: req.method,
				path: targetPath,
				headers,
			},
			(upstreamRes) => {
				const outHeaders = stripHopByHop({
					...upstreamRes.headers,
				}) as Record<string, string | string[] | undefined>;
				// Strip `Secure`, `Domain=...`, and `__Secure-`/`__Host-` cookie name
				// prefixes over plain LAN HTTP so iOS Safari / Android Chrome store cookies.
				const rewriteCookie = (c: string) =>
					c
						.replace(/^__(?:Secure|Host)-/i, "")
						.replace(/;\s*Secure/gi, "")
						.replace(/;\s*Domain=[^;]*/gi, "");
				const setCookie = outHeaders["set-cookie"];
				if (Array.isArray(setCookie)) {
					outHeaders["set-cookie"] = setCookie.map(rewriteCookie);
				} else if (typeof setCookie === "string") {
					outHeaders["set-cookie"] = rewriteCookie(setCookie);
				}
				upstreamRes.on("error", () => {
					res.destroy();
				});
				res.writeHead(upstreamRes.statusCode ?? 502, outHeaders);
				upstreamRes.pipe(res);
			},
		);

		res.on("close", () => {
			if (!res.writableEnded) {
				upstreamReq.destroy();
			}
		});

		upstreamReq.on("error", (err) => {
			console.warn(
				`[lan-remote] Upstream unreachable (${targetOrigin.origin}):`,
				err,
			);
			if (!res.headersSent) {
				res.writeHead(502, { "content-type": "application/json" });
			}
			res.end(JSON.stringify({ error: "Upstream service unreachable" }));
		});

		req.pipe(upstreamReq);
	}

	private async handleHttp(
		req: IncomingMessage,
		res: ServerResponse,
		bundleDir: string,
	): Promise<void> {
		const method = (req.method ?? "GET").toUpperCase();
		const url = new URL(req.url ?? "/", "http://127.0.0.1");
		const pathname = url.pathname;
		const clientIp = req.socket.remoteAddress ?? "unknown";

		// 1. Pairing endpoint: supports both GET (QR scan) and POST (manual form).
		if ((method === "GET" || method === "POST") && pathname === "/lan-pair") {
			const rate = this.checkPairRateLimit(clientIp);
			if (!rate.allowed) {
				res.writeHead(429, {
					"content-type": "text/html; charset=utf-8",
					"cache-control": "no-store",
					"referrer-policy": "no-referrer",
					"retry-after": String(rate.retrySec),
				});
				res.end(renderGateHtml(`尝试次数过多，请在 ${rate.retrySec} 秒后重试`));
				return;
			}

			const candidate = await readFormOrQueryToken(req, url);
			if (!candidate || !safeEqual(candidate, this.token)) {
				this.recordPairFailure(clientIp);
				res.writeHead(401, {
					"content-type": "text/html; charset=utf-8",
					"cache-control": "no-store",
					"referrer-policy": "no-referrer",
				});
				res.end(renderGateHtml("配对口令无效或已重置，请重新扫码"));
				return;
			}
			this.pairAttempts.delete(clientIp);
			const sessionToken = this.issueSessionToken();
			const signInToken = await this.deps.mintSignInToken().catch(() => null);
			res.writeHead(303, {
				"set-cookie": `${GATE_COOKIE_NAME}=${encodeURIComponent(sessionToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`,
				location: signInToken
					? `/#lanSignIn=${encodeURIComponent(signInToken)}`
					: "/",
				"cache-control": "no-store",
				"referrer-policy": "no-referrer",
			});
			res.end();
			return;
		}

		// 2. Enforce LAN pairing gate on all routes.
		const isProxied = isProxiedPathname(pathname);
		if (!this.isGateAuthorized(req)) {
			if (isProxied) {
				res.writeHead(401, { "content-type": "application/json" });
				res.end(JSON.stringify({ error: "LAN pairing required" }));
				return;
			}
			res.writeHead(200, {
				"content-type": "text/html; charset=utf-8",
				"cache-control": "no-store",
				"referrer-policy": "no-referrer",
			});
			res.end(renderGateHtml());
			return;
		}

		// Reject cross-origin mutating proxy requests (cross-port CSRF defense).
		const isMutating =
			method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
		if (isProxied && isMutating && !this.passesOriginCheck(req, true)) {
			res.writeHead(403, { "content-type": "application/json" });
			res.end(JSON.stringify({ error: "Cross-origin request rejected" }));
			return;
		}

		// 3. Reverse proxy `/api/*` -> local Next.js API server (`:3001`)
		if (pathname === "/api" || pathname.startsWith("/api/")) {
			await this.proxyHttp(
				req,
				res,
				getUpstreamOrigin("api"),
				`${pathname}${url.search}`,
				true,
			);
			return;
		}

		// 4. Reverse proxy `/relay/*` -> local Relay worker (`:3013`)
		if (pathname === "/relay" || pathname.startsWith("/relay/")) {
			const stripped = pathname.slice("/relay".length) || "/";
			await this.proxyHttp(
				req,
				res,
				getUpstreamOrigin("relay"),
				`${stripped}${url.search}`,
				false,
			);
			return;
		}

		// 5. Reverse proxy `/realtime/*` -> local Realtime worker (`:3018`)
		if (pathname === "/realtime" || pathname.startsWith("/realtime/")) {
			const stripped = pathname.slice("/realtime".length) || "/";
			await this.proxyHttp(
				req,
				res,
				getUpstreamOrigin("realtime"),
				`${stripped}${url.search}`,
				false,
			);
			return;
		}

		// 6. Serve official Expo Web static bundle with SPA fallback to index.html
		let decoded: string;
		try {
			decoded = decodeURIComponent(pathname);
		} catch {
			res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
			res.end("Bad Request");
			return;
		}
		const normalizedRoot = resolve(bundleDir);
		const safeRel = normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, "");
		const candidate = resolve(normalizedRoot, `.${sep}${safeRel}`);
		let filePath = join(normalizedRoot, "index.html");
		if (
			candidate === normalizedRoot ||
			candidate.startsWith(`${normalizedRoot}${sep}`)
		) {
			const info = await stat(candidate).catch(() => null);
			if (info?.isFile()) {
				filePath = candidate;
			}
		}

		let content: Buffer | string = await readFile(filePath);
		const isHtml = extname(filePath) === ".html";
		if (isHtml) {
			const html = content.toString("utf8");
			const pwaMeta =
				'<meta name="theme-color" content="#0a0a0a"/><meta name="referrer" content="no-referrer"/><meta name="apple-mobile-web-app-capable" content="yes"/><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"/><style>html,body,#root{background:#0a0a0a;color:#fafafa;height:100dvh;touch-action:manipulation;-webkit-tap-highlight-color:transparent;}</style>';
			content = html.includes("</head>")
				? html.replace("</head>", `${pwaMeta}</head>`)
				: html;
		}
		const isStaticAsset = pathname.startsWith("/_expo/static/");
		res.writeHead(200, {
			"content-type":
				CONTENT_TYPES[extname(filePath)] ?? "application/octet-stream",
			"cache-control": isStaticAsset
				? "public, max-age=31536000, immutable"
				: "no-store",
			"referrer-policy": "no-referrer",
			"x-frame-options": "DENY",
		});
		res.end(content);
	}
}

let singleton: LanRemoteServer | null = null;

export function getLanRemoteServer(): LanRemoteServer {
	singleton ??= new LanRemoteServer();
	return singleton;
}
