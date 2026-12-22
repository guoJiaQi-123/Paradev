import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { session as electronSession } from "electron";
import { BROWSER_PARTITION } from "shared/constants";
import { z } from "zod";
import { publicProcedure, router } from "..";
import { getProcessEnvWithShellPath } from "./utils/shell-env";

export type LocalWebAppId = "magpie" | "magpie-devbox" | "omnilogue";

const MAGPIE_WEB_PAGE_CONFIG = join(
	homedir(),
	".config",
	"magpie",
	"web-page.json",
);

const MAGPIE_BIN_CANDIDATES = [
	"/Applications/magpie.app/Contents/MacOS/magpie",
	join(homedir(), "Applications", "magpie.app", "Contents", "MacOS", "magpie"),
	join(homedir(), ".local", "bin", "magpie"),
];

const CCHV_SERVER_CANDIDATES = [
	"/opt/homebrew/opt/cchv-server/bin/cchv-server",
	"/opt/homebrew/bin/cchv-server",
	"/usr/local/bin/cchv-server",
];

const DEFAULT_MAGPIE_PORT = 3430;
const DEFAULT_OMNILOGUE_PORT = 3727;

interface MagpieWebPageConfig extends Record<string, unknown> {
	mode?: string;
	port?: number;
	key?: string;
}

export interface LocalWebAppStatus {
	id: LocalWebAppId;
	name: string;
	url: string;
	displayUrl: string;
	port: number;
	running: boolean;
	binaryAvailable: boolean;
	error: string | null;
}

const inFlightStarts = new Map<LocalWebAppId, Promise<LocalWebAppStatus>>();
const spawnedChildPids = new Set<number>();
let magpieConfigLock: Promise<unknown> = Promise.resolve();

export function stopSpawnedLocalWebApps(): void {
	for (const pid of spawnedChildPids) {
		try {
			process.kill(-pid, "SIGTERM");
		} catch {
			try {
				process.kill(pid, "SIGTERM");
			} catch {}
		}
	}
	spawnedChildPids.clear();
}

function resolveBinary(
	candidates: readonly string[],
	binaryName: string,
	pathEnv?: string,
): string | null {
	for (const candidate of candidates) {
		if (existsSync(candidate)) return candidate;
	}
	if (pathEnv) {
		for (const dir of pathEnv.split(delimiter)) {
			if (!dir) continue;
			const full = join(dir, binaryName);
			if (existsSync(full)) return full;
		}
	}
	return null;
}

async function probeHttpReady(
	url: string,
	validate?: (res: Response) => Promise<boolean> | boolean,
	timeoutMs = 700,
): Promise<boolean> {
	try {
		const res = await fetch(url, {
			method: "GET",
			redirect: "manual",
			signal: AbortSignal.timeout(timeoutMs),
		});
		if (validate) {
			return await validate(res);
		}
		return res.status >= 200 && res.status < 500;
	} catch {
		return false;
	}
}

async function probeMagpieUrlReady(
	origin: string,
	timeoutMs = 700,
): Promise<boolean> {
	return probeHttpReady(
		`${origin.replace(/\/+$/, "")}/`,
		async (res) => {
			const setCookie = res.headers.get("set-cookie") ?? "";
			if (res.status === 303 || setCookie.toLowerCase().includes("magpie")) {
				return true;
			}
			if (res.status === 200 || res.status === 401) {
				const text = await res.text().catch(() => "");
				const lower = text.toLowerCase();
				return lower.includes("magpie") || text.includes("MAGPIE_WEB_KEY");
			}
			return false;
		},
		timeoutMs,
	);
}

async function probeMagpieReady(port: number): Promise<boolean> {
	return probeMagpieUrlReady(`http://127.0.0.1:${port}`);
}

async function primeMagpieBrowserSessionForOrigin(
	origin: string,
	key: string,
): Promise<boolean> {
	if (!key) return false;
	const cleanOrigin = origin.replace(/\/+$/, "");
	try {
		const authUrl = `${cleanOrigin}/?k=${encodeURIComponent(key)}`;
		const res = await fetch(authUrl, {
			method: "GET",
			redirect: "manual",
			signal: AbortSignal.timeout(2000),
		});
		const setCookies =
			typeof res.headers.getSetCookie === "function"
				? res.headers.getSetCookie()
				: [];
		const fallback = res.headers.get("set-cookie");
		const rawList =
			setCookies.length > 0 ? setCookies : fallback ? [fallback] : [];
		if (rawList.length === 0) return false;

		const ses = electronSession.fromPartition(BROWSER_PARTITION);
		for (const raw of rawList) {
			const [first] = raw.split(";");
			if (!first) continue;
			const eq = first.indexOf("=");
			if (eq <= 0) continue;
			const name = first.slice(0, eq).trim();
			const value = first.slice(eq + 1).trim();
			await ses.cookies.set({
				url: cleanOrigin,
				name,
				value,
				path: "/",
				httpOnly: /\bhttponly\b/i.test(raw),
				sameSite: "lax",
			});
		}
		return true;
	} catch {
		return false;
	}
}

async function primeMagpieBrowserSession(
	port: number,
	key: string,
): Promise<boolean> {
	return primeMagpieBrowserSessionForOrigin(`http://127.0.0.1:${port}`, key);
}

async function probeOmnilogueReady(port: number): Promise<boolean> {
	return probeHttpReady(`http://127.0.0.1:${port}/health`, async (res) => {
		if (res.status !== 200) return false;
		const data = (await res.json().catch(() => null)) as {
			status?: string;
		} | null;
		return data?.status === "ok";
	});
}

async function spawnDetachedAndWait(options: {
	binary: string;
	args: string[];
	env: Record<string, string>;
	probe: () => Promise<boolean>;
	timeoutLabel: string;
	maxWaitMs?: number;
}): Promise<{ running: boolean; error: string | null }> {
	const { binary, args, env, probe, timeoutLabel, maxWaitMs = 4500 } = options;

	let spawnError: Error | null = null;
	let exitCode: number | null = null;

	let child: ReturnType<typeof spawn>;
	try {
		child = spawn(binary, args, {
			detached: true,
			stdio: "ignore",
			env,
		});
	} catch (err) {
		return {
			running: false,
			error: err instanceof Error ? err.message : `${timeoutLabel} 启动失败`,
		};
	}

	const pid = child.pid;
	if (typeof pid === "number") {
		spawnedChildPids.add(pid);
	}

	child.once("error", (err) => {
		spawnError = err;
		if (typeof pid === "number") spawnedChildPids.delete(pid);
	});
	child.once("exit", (code) => {
		exitCode = code ?? 1;
		if (typeof pid === "number") spawnedChildPids.delete(pid);
	});
	child.unref();

	const deadline = Date.now() + maxWaitMs;
	while (Date.now() < deadline) {
		if (spawnError !== null) {
			const errMsg = (spawnError as Error).message;
			return {
				running: false,
				error: `${timeoutLabel} 启动失败：${errMsg}`,
			};
		}
		if (await probe()) {
			return { running: true, error: null };
		}
		if (exitCode !== null && exitCode !== 0) {
			return {
				running: false,
				error: `${timeoutLabel} 进程提前退出（exit ${exitCode}）`,
			};
		}
		await new Promise((r) => setTimeout(r, 200));
	}

	return {
		running: false,
		error: `启动 ${timeoutLabel} 超时`,
	};
}

function readOrInitMagpieWebConfig(): Promise<{
	port: number;
	key: string;
}> {
	const next = magpieConfigLock.then(
		() => readOrInitMagpieWebConfigUnlocked(),
		() => readOrInitMagpieWebConfigUnlocked(),
	);
	magpieConfigLock = next;
	return next;
}

async function readOrInitMagpieWebConfigUnlocked(): Promise<{
	port: number;
	key: string;
}> {
	let parsed: MagpieWebPageConfig = {};
	try {
		const raw = await readFile(MAGPIE_WEB_PAGE_CONFIG, "utf8");
		const json = JSON.parse(raw) as unknown;
		if (json && typeof json === "object" && !Array.isArray(json)) {
			parsed = json as MagpieWebPageConfig;
		}
	} catch {
		// File absent or unreadable; initialize below.
	}

	const port =
		typeof parsed.port === "number" &&
		parsed.port >= 1024 &&
		parsed.port <= 65535
			? parsed.port
			: DEFAULT_MAGPIE_PORT;

	const alreadyRunning = await probeMagpieReady(port);

	let key = typeof parsed.key === "string" ? parsed.key.trim() : "";
	let needsWrite = false;

	// Never overwrite a non-empty key while Magpie WebUI is already running on that port.
	if (
		!key ||
		(!alreadyRunning && (key.length < 16 || !/^[A-Za-z0-9._~-]+$/.test(key)))
	) {
		key = randomBytes(16).toString("hex");
		needsWrite = true;
	}
	const mode =
		parsed.mode === "local" || parsed.mode === "lan" ? parsed.mode : "local";
	if (!alreadyRunning && parsed.mode !== mode) {
		needsWrite = true;
	}

	if (needsWrite) {
		const next: MagpieWebPageConfig = {
			...parsed,
			mode,
			key,
		};
		if (port !== DEFAULT_MAGPIE_PORT) {
			next.port = port;
		} else {
			delete next.port;
		}

		const dir = dirname(MAGPIE_WEB_PAGE_CONFIG);
		await mkdir(dir, { recursive: true, mode: 0o700 });
		const tmpPath = `${MAGPIE_WEB_PAGE_CONFIG}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
		await writeFile(tmpPath, `${JSON.stringify(next, null, 2)}\n`, {
			mode: 0o600,
		});
		await chmod(tmpPath, 0o600);
		await rename(tmpPath, MAGPIE_WEB_PAGE_CONFIG);
	}

	return { port, key };
}

async function resolveMagpieStatusInternal(
	autoStart: boolean,
): Promise<LocalWebAppStatus> {
	const shellEnv = await getProcessEnvWithShellPath();
	const binary = resolveBinary(MAGPIE_BIN_CANDIDATES, "magpie", shellEnv.PATH);
	let port = DEFAULT_MAGPIE_PORT;
	let key = "";
	let error: string | null = null;

	try {
		const cfg = await readOrInitMagpieWebConfig();
		port = cfg.port;
		key = cfg.key;
	} catch (err) {
		error = err instanceof Error ? err.message : "无法读取 Magpie Web 配置";
	}

	let running = await probeMagpieReady(port);

	if (!running && autoStart && binary && key) {
		const started = await spawnDetachedAndWait({
			binary,
			args: ["web", "--addr", `127.0.0.1:${port}`, "--no-open"],
			env: { ...shellEnv, MAGPIE_WEB_KEY: key },
			probe: () => probeMagpieReady(port),
			timeoutLabel: `Magpie WebUI (127.0.0.1:${port})`,
		});
		running = started.running;
		error = started.error;
	}

	const displayUrl = `http://127.0.0.1:${port}`;
	let url = displayUrl;
	if (running && key) {
		const primed = await primeMagpieBrowserSession(port, key);
		if (!primed) {
			url = `${displayUrl}/?k=${encodeURIComponent(key)}`;
		}
	}

	return {
		id: "magpie",
		name: "Magpie",
		url,
		displayUrl,
		port,
		running,
		binaryAvailable: binary !== null,
		error,
	};
}

async function resolveOmnilogueStatusInternal(
	autoStart: boolean,
): Promise<LocalWebAppStatus> {
	const shellEnv = await getProcessEnvWithShellPath();
	const binary = resolveBinary(
		CCHV_SERVER_CANDIDATES,
		"cchv-server",
		shellEnv.PATH,
	);
	const port = DEFAULT_OMNILOGUE_PORT;
	let error: string | null = null;

	let running = await probeOmnilogueReady(port);

	if (!running && autoStart && binary) {
		const started = await spawnDetachedAndWait({
			binary,
			args: [
				"--serve",
				"--host",
				"127.0.0.1",
				"--port",
				String(port),
				"--no-auth",
			],
			env: shellEnv,
			probe: () => probeOmnilogueReady(port),
			timeoutLabel: `Omnilogue (127.0.0.1:${port})`,
		});
		running = started.running;
		error = started.error;
	}

	const displayUrl = `http://127.0.0.1:${port}`;
	return {
		id: "omnilogue",
		name: "History Viewer",
		url: displayUrl,
		displayUrl,
		port,
		running,
		binaryAvailable: binary !== null,
		error,
	};
}

function getDevboxMagpieConfig(): {
	displayUrl: string;
	port: number;
	key: string;
} | null {
	const rawUrl = (process.env.DEVBOX_MAGPIE_URL || "")
		.trim()
		.replace(/\/+$/, "");
	if (!rawUrl) return null;
	try {
		const parsed = new URL(rawUrl);
		const port = parsed.port
			? Number(parsed.port)
			: parsed.protocol === "https:"
				? 443
				: 80;
		return {
			displayUrl: parsed.origin,
			port,
			key: (process.env.DEVBOX_MAGPIE_KEY || "").trim(),
		};
	} catch {
		return null;
	}
}

async function resolveDevboxMagpieStatusInternal(): Promise<LocalWebAppStatus> {
	const cfg = getDevboxMagpieConfig();
	if (!cfg) {
		return {
			id: "magpie-devbox",
			name: "Magpie (Devbox)",
			url: "",
			displayUrl: "",
			port: 3426,
			running: false,
			binaryAvailable: false,
			error:
				"未配置 DEVBOX_MAGPIE_URL（请使用 Paradev Brain 薄客户端或在 .env.brain 中配置）。",
		};
	}

	const running = await probeMagpieUrlReady(cfg.displayUrl, 2000);
	let url = cfg.displayUrl;
	if (running && cfg.key) {
		const primed = await primeMagpieBrowserSessionForOrigin(
			cfg.displayUrl,
			cfg.key,
		);
		if (!primed) {
			url = `${cfg.displayUrl}/?k=${encodeURIComponent(cfg.key)}`;
		}
	}

	return {
		id: "magpie-devbox",
		name: "Magpie (Devbox)",
		url,
		displayUrl: cfg.displayUrl,
		port: cfg.port,
		running,
		binaryAvailable: false,
		error: running
			? null
			: `无法连接到 Devbox Magpie (${cfg.displayUrl})，请确认 devbox 容器内 magpie web 正在监听 0.0.0.0:${cfg.port}。`,
	};
}

function resolveWithSingleFlight(
	id: LocalWebAppId,
	autoStart: boolean,
): Promise<LocalWebAppStatus> {
	const existing = inFlightStarts.get(id);
	if (existing) return existing;

	const run = () => {
		if (id === "magpie") return resolveMagpieStatusInternal(autoStart);
		if (id === "magpie-devbox") return resolveDevboxMagpieStatusInternal();
		return resolveOmnilogueStatusInternal(autoStart);
	};

	if (!autoStart) {
		return run();
	}

	const promise = run().finally(() => {
		if (inFlightStarts.get(id) === promise) {
			inFlightStarts.delete(id);
		}
	});
	inFlightStarts.set(id, promise);
	return promise;
}

const localWebAppIdSchema = z.enum(["magpie", "magpie-devbox", "omnilogue"]);

export interface MagpieUsageRequestRow {
	id: string;
	time: string;
	agent: string;
	provider: string;
	providerAccount: string;
	model: string;
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	reasoningTokens: number;
	cacheHitRate: number | null;
	costUsd: number;
	ms: number;
	ttftMs: number;
	tokensPerSec: number | null;
	status: number;
	effort: string;
	session: string;
}

export interface MagpieSessionUsageResult {
	ok: boolean;
	target: "devbox" | "local";
	magpieUrl: string;
	error: string | null;
	summary: {
		calls: number;
		errors: number;
		totalInputTokens: number;
		totalOutputTokens: number;
		totalCacheReadTokens: number;
		cacheHitRate: number | null;
		totalCostUsd: number;
		avgTtftMs: number | null;
		avgTokensPerSec: number | null;
		models: Array<{ model: string; calls: number }>;
	};
	rows: MagpieUsageRequestRow[];
}

const magpieCookieCache = new Map<string, string>();

async function fetchMagpieCookieHeader(
	origin: string,
	key: string,
): Promise<string | null> {
	if (!key) return null;
	try {
		const res = await fetch(`${origin}/?k=${encodeURIComponent(key)}`, {
			method: "GET",
			redirect: "manual",
			signal: AbortSignal.timeout(2500),
		});
		const setCookies =
			typeof res.headers.getSetCookie === "function"
				? res.headers.getSetCookie()
				: [];
		const fallback = res.headers.get("set-cookie");
		const rawList =
			setCookies.length > 0 ? setCookies : fallback ? [fallback] : [];
		const pairs = rawList
			.map((raw) => raw.split(";")[0]?.trim())
			.filter((part): part is string => Boolean(part && part.includes("=")));
		if (pairs.length === 0) return null;
		const header = pairs.join("; ");
		magpieCookieCache.set(origin, header);
		return header;
	} catch {
		return null;
	}
}

async function fetchMagpieRequestsJson(
	origin: string,
	key: string,
	period: "7d" | "30d",
): Promise<Record<string, unknown>> {
	const url = `${origin}/api/usage/requests?period=${period}&limit=2000`;
	let cookie = magpieCookieCache.get(origin) ?? null;
	if (!cookie && key) {
		cookie = await fetchMagpieCookieHeader(origin, key);
	}

	const doFetch = (cookieHeader: string | null) =>
		fetch(url, {
			method: "GET",
			redirect: "manual",
			headers: cookieHeader ? { Cookie: cookieHeader } : undefined,
			signal: AbortSignal.timeout(4000),
		});

	let res = await doFetch(cookie);
	if ((res.status === 401 || res.status === 303) && key) {
		cookie = await fetchMagpieCookieHeader(origin, key);
		if (cookie) {
			res = await doFetch(cookie);
		}
	}
	if (!res.ok) {
		throw new Error(`Magpie API 返回 HTTP ${res.status}`);
	}
	return (await res.json()) as Record<string, unknown>;
}

async function queryMagpieSessionUsage(input: {
	target: "devbox" | "local";
	sessionIds: string[];
	period: "7d" | "30d";
}): Promise<MagpieSessionUsageResult> {
	const emptySummary = {
		calls: 0,
		errors: 0,
		totalInputTokens: 0,
		totalOutputTokens: 0,
		totalCacheReadTokens: 0,
		cacheHitRate: null,
		totalCostUsd: 0,
		avgTtftMs: null,
		avgTokensPerSec: null,
		models: [],
	};

	let origin = "";
	let key = "";
	if (input.target === "devbox") {
		const cfg = getDevboxMagpieConfig();
		if (!cfg) {
			return {
				ok: false,
				target: input.target,
				magpieUrl: "",
				error: "未配置 Devbox Magpie 地址",
				summary: emptySummary,
				rows: [],
			};
		}
		origin = cfg.displayUrl;
		key = cfg.key;
	} else {
		const cfg = await readOrInitMagpieWebConfig().catch(() => null);
		const port = cfg?.port ?? DEFAULT_MAGPIE_PORT;
		origin = `http://127.0.0.1:${port}`;
		key = cfg?.key ?? "";
	}

	const wanted = new Set(
		input.sessionIds.map((s) => s.trim().toLowerCase()).filter(Boolean),
	);
	if (wanted.size === 0) {
		return {
			ok: true,
			target: input.target,
			magpieUrl: origin,
			error: null,
			summary: emptySummary,
			rows: [],
		};
	}

	try {
		const payload = await fetchMagpieRequestsJson(origin, key, input.period);
		const rawRows = Array.isArray(payload.rows)
			? (payload.rows as Array<Record<string, unknown>>)
			: [];

		const matched: MagpieUsageRequestRow[] = [];
		const modelCounts = new Map<string, number>();
		let errors = 0;
		let totalInputTokens = 0;
		let totalOutputTokens = 0;
		let totalCacheReadTokens = 0;
		let totalCostUsd = 0;
		let ttftSum = 0;
		let ttftCount = 0;
		let speedOutSum = 0;
		let speedMsSum = 0;

		for (const raw of rawRows) {
			const s1 =
				typeof raw.session === "string" ? raw.session.trim().toLowerCase() : "";
			const s2 =
				typeof raw.native_session === "string"
					? raw.native_session.trim().toLowerCase()
					: "";
			if (!wanted.has(s1) && !wanted.has(s2)) continue;

			const inTok = Number(raw.in ?? 0) || 0;
			const outTok = Number(raw.out ?? 0) || 0;
			const cacheRead = Number(raw.cache_read ?? 0) || 0;
			const cacheWrite = Number(raw.cache_write ?? 0) || 0;
			const reasoning = Number(raw.reasoning ?? 0) || 0;
			const rowInput = inTok + cacheRead + cacheWrite;
			const cacheHitRate = rowInput > 0 ? cacheRead / rowInput : null;
			const costUsd = Number(raw.cost ?? 0) || 0;
			const ms = Number(raw.ms ?? 0) || 0;
			const ttftMs = Number(raw.ttft_ms ?? 0) || 0;
			const flowMs = Number(raw.flow_ms ?? 0) || 0;
			const tokensPerSec =
				flowMs > 0 && outTok > 0 ? outTok / (flowMs / 1000) : null;
			const status = Number(raw.status ?? 0) || 0;
			const model = String(raw.served || raw.model || raw.req || "unknown");

			if (status >= 400 || status === 0) errors += 1;
			totalInputTokens += rowInput;
			totalOutputTokens += outTok;
			totalCacheReadTokens += cacheRead;
			totalCostUsd += costUsd;
			if (ttftMs > 0) {
				ttftSum += ttftMs;
				ttftCount += 1;
			}
			if (flowMs > 0 && outTok > 0) {
				speedOutSum += outTok;
				speedMsSum += flowMs;
			}
			modelCounts.set(model, (modelCounts.get(model) ?? 0) + 1);

			matched.push({
				id: String(raw.route_id ?? raw.rid ?? `${raw.t}-${matched.length}`),
				time: String(raw.t ?? ""),
				agent: String(raw.agentName || raw.agent || ""),
				provider: String(raw.providerName || raw.provider || ""),
				providerAccount: String(raw.providerAccount || raw.host || ""),
				model,
				inputTokens: rowInput,
				outputTokens: outTok,
				cacheReadTokens: cacheRead,
				cacheWriteTokens: cacheWrite,
				reasoningTokens: reasoning,
				cacheHitRate,
				costUsd,
				ms,
				ttftMs,
				tokensPerSec,
				status,
				effort: String(raw.effort || ""),
				session: String(raw.session || raw.native_session || ""),
			});
		}

		const models = [...modelCounts.entries()]
			.sort((a, b) => b[1] - a[1])
			.map(([model, calls]) => ({ model, calls }));

		return {
			ok: true,
			target: input.target,
			magpieUrl: origin,
			error: null,
			summary: {
				calls: matched.length,
				errors,
				totalInputTokens,
				totalOutputTokens,
				totalCacheReadTokens,
				cacheHitRate:
					totalInputTokens > 0 ? totalCacheReadTokens / totalInputTokens : null,
				totalCostUsd,
				avgTtftMs: ttftCount > 0 ? ttftSum / ttftCount : null,
				avgTokensPerSec:
					speedMsSum > 0 ? speedOutSum / (speedMsSum / 1000) : null,
				models,
			},
			rows: matched.slice(0, 200),
		};
	} catch (err) {
		return {
			ok: false,
			target: input.target,
			magpieUrl: origin,
			error: err instanceof Error ? err.message : "无法获取 Magpie 调用记录",
			summary: emptySummary,
			rows: [],
		};
	}
}

export const createLocalWebAppsRouter = () =>
	router({
		resolve: publicProcedure
			.input(
				z.object({
					id: localWebAppIdSchema,
					autoStart: z.boolean().optional(),
				}),
			)
			.query(async ({ input }): Promise<LocalWebAppStatus> => {
				return resolveWithSingleFlight(input.id, input.autoStart ?? false);
			}),

		ensureRunning: publicProcedure
			.input(z.object({ id: localWebAppIdSchema }))
			.mutation(async ({ input }): Promise<LocalWebAppStatus> => {
				return resolveWithSingleFlight(input.id, true);
			}),

		openExternalUrl: publicProcedure
			.input(z.object({ id: localWebAppIdSchema }))
			.mutation(async ({ input }): Promise<{ url: string }> => {
				const status = await resolveWithSingleFlight(input.id, true);
				if (input.id === "magpie") {
					const cfg = await readOrInitMagpieWebConfig().catch(() => null);
					if (cfg?.key) {
						return {
							url: `http://127.0.0.1:${cfg.port}/?k=${encodeURIComponent(cfg.key)}`,
						};
					}
				}
				if (input.id === "magpie-devbox") {
					const cfg = getDevboxMagpieConfig();
					if (cfg?.key) {
						return {
							url: `${cfg.displayUrl}/?k=${encodeURIComponent(cfg.key)}`,
						};
					}
				}
				return { url: status.displayUrl };
			}),

		magpieSessionUsage: publicProcedure
			.input(
				z.object({
					target: z.enum(["devbox", "local"]),
					sessionIds: z.array(z.string()).max(20),
					period: z.enum(["7d", "30d"]).optional(),
				}),
			)
			.query(async ({ input }): Promise<MagpieSessionUsageResult> => {
				return queryMagpieSessionUsage({
					target: input.target,
					sessionIds: input.sessionIds,
					period: input.period ?? "30d",
				});
			}),
	});
