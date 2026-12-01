import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { ALLOWED_QUOTA_SOURCES } from "shared/quota-sources";
import { z } from "zod";
import { publicProcedure, router } from "..";
import { getProcessEnvWithShellPath } from "./utils/shell-env";

const execFileAsync = promisify(execFile);

const CACHE_PATH = join(
	homedir(),
	"Library",
	"Application Support",
	"Resource Quota",
	"cache.json",
);

const COLLECTOR_CANDIDATES = [
	join(
		homedir(),
		"Applications",
		"Resource Quota.app",
		"Contents",
		"Resources",
		"collector.py",
	),
	join(homedir(), "evolving", "work", "resource-quota", "collector.py"),
];

const AUTO_INTERVAL_MS = 30_000;
const STALE_THRESHOLD_SEC = 90;

const quotaSourceEnum = z.enum(ALLOWED_QUOTA_SOURCES);

const quotaWindowSchema = z.object({
	id: z.string(),
	label: z.string(),
	remainingPct: z.number().nullable(),
	resetsAt: z.string().nullable().optional(),
});

const rawQuotaBalanceSchema = z.object({
	label: z.string(),
	value: z.string().optional(),
	remaining: z.number().optional(),
	unit: z.string().nullable().optional(),
});

const quotaBalanceSchema = z.object({
	label: z.string(),
	value: z.string(),
});

const quotaModelSchema = z.object({
	id: z.string(),
	text: z.string(),
	status: z.number().optional(),
});

const rawQuotaResourceSchema = z.object({
	resource: z.string(),
	name: z.string(),
	status: z.string(),
	windows: z.array(quotaWindowSchema).default([]),
	balances: z.array(rawQuotaBalanceSchema).default([]),
	problem: z.string().nullable().optional(),
	lastAttemptAt: z.number().optional(),
	lastSuccessAt: z.number().optional(),
	retryAt: z.number().optional(),
	stale: z.boolean().default(false),
	models: z.array(quotaModelSchema).default([]),
});

const quotaResourceSchema = z.object({
	resource: z.string(),
	name: z.string(),
	status: z.string(),
	windows: z.array(quotaWindowSchema).default([]),
	balances: z.array(quotaBalanceSchema).default([]),
	problem: z.string().nullable().optional(),
	lastAttemptAt: z.number().optional(),
	lastSuccessAt: z.number().optional(),
	retryAt: z.number().optional(),
	stale: z.boolean().default(false),
	models: z.array(quotaModelSchema).default([]),
});

const quotaSnapshotSchema = z.object({
	resources: z.array(quotaResourceSchema),
	collectorAvailable: z.boolean(),
	backgroundCollectorActive: z.boolean(),
	generatedAt: z.number(),
	error: z.string().nullable(),
});

export type QuotaWindow = z.infer<typeof quotaWindowSchema>;
export type QuotaModel = z.infer<typeof quotaModelSchema>;
export type QuotaResource = z.infer<typeof quotaResourceSchema>;
export type QuotaSnapshot = z.infer<typeof quotaSnapshotSchema>;

const PREFERRED_ORDER: readonly string[] = ALLOWED_QUOTA_SOURCES;

function findCollectorPath(): string | null {
	for (const candidate of COLLECTOR_CANDIDATES) {
		if (existsSync(candidate)) return candidate;
	}
	return null;
}

function formatBalanceValue(b: z.infer<typeof rawQuotaBalanceSchema>): string {
	if (typeof b.value === "string" && b.value.length > 0) return b.value;
	if (typeof b.remaining === "number") {
		const num = Number.isInteger(b.remaining)
			? String(b.remaining)
			: b.remaining.toFixed(2);
		return b.unit ? `${num} ${b.unit}` : num;
	}
	return "--";
}

function normalizePayload(raw: unknown, nowSec: number): QuotaResource[] {
	if (!raw || typeof raw !== "object") return [];
	const record = raw as { resources?: unknown };
	const rawResources = record.resources;
	const items: unknown[] = Array.isArray(rawResources)
		? rawResources
		: rawResources && typeof rawResources === "object"
			? Object.values(rawResources as Record<string, unknown>)
			: [];

	const parsed: QuotaResource[] = [];
	for (const item of items) {
		const result = rawQuotaResourceSchema.safeParse(item);
		if (result.success) {
			const row = result.data;
			const isStale =
				row.stale ||
				(typeof row.lastSuccessAt === "number" &&
					(row.status !== "ok" ||
						nowSec - row.lastSuccessAt > STALE_THRESHOLD_SEC));
			parsed.push({
				...row,
				balances: row.balances.map((b) => ({
					label: b.label,
					value: formatBalanceValue(b),
				})),
				stale: isStale,
			});
		}
	}

	parsed.sort((a, b) => {
		const ia = PREFERRED_ORDER.indexOf(a.resource);
		const ib = PREFERRED_ORDER.indexOf(b.resource);
		const ra = ia === -1 ? 999 : ia;
		const rb = ib === -1 ? 999 : ib;
		return ra - rb || a.name.localeCompare(b.name);
	});
	return parsed;
}

let bgTimer: ReturnType<typeof setInterval> | null = null;
let bgInFlight = false;
let manualQueue: Promise<QuotaSnapshot> = Promise.resolve({
	resources: [],
	collectorAvailable: false,
	backgroundCollectorActive: false,
	generatedAt: 0,
	error: null,
});

async function runCollector(mode: "automatic" | "manual", source?: string) {
	const collectorPath = findCollectorPath();
	if (!collectorPath) return null;
	const args = [collectorPath, mode];
	if (source) {
		args.push("--source", source);
	}
	const env = await getProcessEnvWithShellPath();
	const { stdout } = await execFileAsync("/usr/bin/python3", args, {
		timeout: 45_000,
		maxBuffer: 4 * 1024 * 1024,
		env,
	});
	const trimmed = stdout.trim();
	if (trimmed.startsWith("{")) {
		return JSON.parse(trimmed) as unknown;
	}
	return null;
}

function sanitizeCollectorError(error: unknown, fallback: string): string {
	if (!(error instanceof Error)) return fallback;
	const code = (error as NodeJS.ErrnoException).code;
	if (code === "ENOENT") return "未找到 Resource Quota 缓存或采集脚本";
	if ((error as { killed?: boolean }).killed) {
		return "Resource Quota 采集超时（45s）";
	}
	return fallback;
}

function ensureBackgroundCollector(): boolean {
	if (!findCollectorPath()) return false;
	if (bgTimer) return true;

	const tick = async () => {
		if (bgInFlight) return;
		bgInFlight = true;
		try {
			// Skip redundant Python spawn if the menu-bar Resource Quota.app already updated cache.json recently.
			const info = await stat(CACHE_PATH).catch(() => null);
			if (info && Date.now() - info.mtimeMs < 25_000) {
				return;
			}
			await runCollector("automatic");
		} catch {
			// Best-effort background refresh; cache.json stays intact via collector's refresh.lock.
		} finally {
			bgInFlight = false;
		}
	};

	void tick();
	bgTimer = setInterval(() => {
		void tick();
	}, AUTO_INTERVAL_MS);
	bgTimer.unref?.();
	return true;
}

export async function readQuotaCache(): Promise<QuotaSnapshot> {
	const collectorPath = findCollectorPath();
	const backgroundCollectorActive = ensureBackgroundCollector();
	const nowSec = Date.now() / 1000;
	try {
		const text = await readFile(CACHE_PATH, "utf8");
		const raw: unknown = JSON.parse(text);
		return {
			resources: normalizePayload(raw, nowSec),
			collectorAvailable: collectorPath !== null,
			backgroundCollectorActive,
			generatedAt: nowSec,
			error: null,
		};
	} catch (error) {
		console.warn("[resource-quota] Failed to read cache.json:", error);
		return {
			resources: [],
			collectorAvailable: collectorPath !== null,
			backgroundCollectorActive,
			generatedAt: nowSec,
			error: sanitizeCollectorError(error, "无法读取 Resource Quota 缓存文件"),
		};
	}
}

async function runCollectorRefreshOnce(
	source?: string,
): Promise<QuotaSnapshot> {
	const collectorPath = findCollectorPath();
	const backgroundCollectorActive = ensureBackgroundCollector();
	const nowSec = Date.now() / 1000;
	if (!collectorPath) {
		return {
			resources: [],
			collectorAvailable: false,
			backgroundCollectorActive,
			generatedAt: nowSec,
			error: "未找到 collector.py",
		};
	}
	try {
		let raw = await runCollector("manual", source);
		let retries = 0;
		while (
			raw &&
			typeof raw === "object" &&
			(raw as { refreshInProgress?: boolean }).refreshInProgress === true &&
			retries < 8
		) {
			retries += 1;
			await new Promise((r) => setTimeout(r, 1200));
			raw = await runCollector("manual", source);
		}
		if (
			raw &&
			typeof raw === "object" &&
			(raw as { refreshInProgress?: boolean }).refreshInProgress === true
		) {
			const cached = await readQuotaCache();
			return {
				...cached,
				error: "后台正在同步额度数据，请稍候再试",
			};
		}
		if (raw) {
			return {
				resources: normalizePayload(raw, Date.now() / 1000),
				collectorAvailable: true,
				backgroundCollectorActive,
				generatedAt: Date.now() / 1000,
				error: null,
			};
		}
		return readQuotaCache();
	} catch (error) {
		console.warn("[resource-quota] Refresh failed:", error);
		const cached = await readQuotaCache();
		return {
			...cached,
			error: sanitizeCollectorError(error, "刷新额度数据失败"),
		};
	}
}

export function runCollectorRefresh(source?: string): Promise<QuotaSnapshot> {
	const next = manualQueue.then(
		() => runCollectorRefreshOnce(source),
		() => runCollectorRefreshOnce(source),
	);
	manualQueue = next;
	return next;
}

export const createResourceQuotaRouter = () => {
	ensureBackgroundCollector();
	return router({
		getSnapshot: publicProcedure
			.output(quotaSnapshotSchema)
			.query(async () => readQuotaCache()),
		refresh: publicProcedure
			.input(z.object({ source: quotaSourceEnum.optional() }).optional())
			.output(quotaSnapshotSchema)
			.mutation(async ({ input }) => runCollectorRefresh(input?.source)),
	});
};
