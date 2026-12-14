import type {
	QuotaResource,
	QuotaWindow,
} from "lib/trpc/routers/resource-quota";

export type MetricTone = "good" | "info" | "warn" | "danger" | "neutral";

export interface ResourceBrandStyle {
	shortLabel: string;
	accent: string;
}

const RESOURCE_BRANDS: Record<string, ResourceBrandStyle> = {
	llmbox: { shortLabel: "L", accent: "#406eed" },
	codex: { shortLabel: "C", accent: "#219675" },
	claude: { shortLabel: "A", accent: "#c76b47" },
	claude_code: { shortLabel: "CC", accent: "#ad4f2e" },
	traex: { shortLabel: "TX", accent: "#8c5cf5" },
	trae_cn: { shortLabel: "TC", accent: "#14a6c7" },
	doubaowork: { shortLabel: "豆", accent: "#4066e0" },
	workbuddy: { shortLabel: "WB", accent: "#db4785" },
	maso: { shortLabel: "M", accent: "#5c6ecc" },
	antigravity: { shortLabel: "AG", accent: "#3b82f6" },
};

export function getResourceBrand(resource: QuotaResource): ResourceBrandStyle {
	return (
		RESOURCE_BRANDS[resource.resource] ?? {
			shortLabel: resource.name.slice(0, 2).toUpperCase(),
			accent: "#c76b47",
		}
	);
}

export function sortResourcesByOrder(
	resources: QuotaResource[],
	order: readonly string[],
): QuotaResource[] {
	if (order.length === 0) return resources;
	const indexMap = new Map(order.map((id, i) => [id, i]));
	const originalIndex = new Map(resources.map((r, i) => [r.resource, i]));
	return [...resources].sort((a, b) => {
		const ia = indexMap.get(a.resource) ?? Number.MAX_SAFE_INTEGER;
		const ib = indexMap.get(b.resource) ?? Number.MAX_SAFE_INTEGER;
		if (ia !== ib) return ia - ib;
		return (
			(originalIndex.get(a.resource) ?? 0) -
			(originalIndex.get(b.resource) ?? 0)
		);
	});
}

export interface ParsedMasoPills {
	slaText: string;
	slaTone: MetricTone;
	ttftText: string | null;
	ttftTone: MetricTone;
	tpsText: string | null;
	tpsTone: MetricTone;
}

export function parseMasoPills(text: string): ParsedMasoPills | null {
	const slaMatch = text.match(/SLA\s+([\d.]+%)/i);
	if (!slaMatch) return null;
	const slaVal = Number.parseFloat(slaMatch[1] ?? "100");
	const slaTone: MetricTone =
		slaVal < 50 ? "danger" : slaVal < 90 ? "warn" : "neutral";

	const ttftMatch = text.match(/TTFT\s+([\d.]+)\s*(ms|s)/i);
	let ttftText: string | null = null;
	let ttftTone: MetricTone = "neutral";
	if (ttftMatch) {
		const rawVal = Number.parseFloat(ttftMatch[1] ?? "0");
		const unit = (ttftMatch[2] ?? "s").toLowerCase();
		const seconds = unit === "ms" ? rawVal / 1000 : rawVal;
		ttftText = `${ttftMatch[1]}${unit}`;
		ttftTone =
			seconds <= 10
				? "good"
				: seconds <= 20
					? "info"
					: seconds <= 30
						? "warn"
						: "danger";
	}

	const tpsMatch = text.match(/TPS\s+([\d.]+)(\s*tok\/s)?/i);
	let tpsText: string | null = null;
	let tpsTone: MetricTone = "neutral";
	if (tpsMatch) {
		const tpsVal = Number.parseFloat(tpsMatch[1] ?? "0");
		tpsText = `${tpsMatch[1]} tok/s`;
		// Same bands as MASO's tpsBand & QuotaMenu.swift: >=40 green, >=20 blue, >=10 amber, slower red
		tpsTone =
			tpsVal >= 40
				? "good"
				: tpsVal >= 20
					? "info"
					: tpsVal >= 10
						? "warn"
						: "danger";
	}

	return {
		slaText: `SLA ${slaMatch[1]}`,
		slaTone,
		ttftText,
		ttftTone,
		tpsText,
		tpsTone,
	};
}

export function pillColorClass(tone: MetricTone): string {
	switch (tone) {
		case "good":
			return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/25";
		case "info":
			return "bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/25";
		case "warn":
			return "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/25";
		case "danger":
			return "bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/25";
		default:
			return "bg-muted/60 text-muted-foreground border-border/60";
	}
}

export function statusToTone(status?: number): MetricTone {
	switch (status) {
		case 1:
			return "good";
		case 2:
			return "warn";
		case 3:
			return "danger";
		case 4:
			return "info";
		default:
			return "neutral";
	}
}

export function displayPct(
	remainingPct: number | null,
	showUsed: boolean,
): number | null {
	if (remainingPct === null || !Number.isFinite(remainingPct)) return null;
	const clamped = Math.max(0, Math.min(100, remainingPct));
	return showUsed ? 100 - clamped : clamped;
}

export function formatPct(pct: number | null): string {
	if (pct === null || !Number.isFinite(pct)) return "--";
	return `${pct < 10 && pct % 1 !== 0 ? pct.toFixed(1) : Math.round(pct)}%`;
}

export function barColorClass(remainingPct: number | null): string {
	if (remainingPct === null) return "bg-muted-foreground/40";
	if (remainingPct <= 10) return "bg-red-500";
	if (remainingPct <= 30) return "bg-amber-500";
	return "bg-emerald-500";
}

export function primaryWindow(resource: QuotaResource): QuotaWindow | null {
	if (resource.windows.length === 0) return null;
	const numeric = resource.windows.filter(
		(w): w is QuotaWindow & { remainingPct: number } =>
			typeof w.remainingPct === "number",
	);
	if (numeric.length === 0) return resource.windows[0] ?? null;
	// Pick the lowest remaining window so tight quotas surface immediately
	return numeric.reduce((lowest, w) =>
		w.remainingPct < lowest.remainingPct ? w : lowest,
	);
}

const MASO_SHORT_WINDOW_NAMES: Record<string, string> = {
	"gemini-4-carbon": "Carbon",
	"gemini-4-neon": "Neon",
	"gpt-6-astra": "Astra",
	"gemini-4-argon": "Argon",
	gpt55: "GPT-5.5",
};

function shortenLeafWindowLabel(leaf: string): string {
	if (leaf === "7 天（总计）" || leaf === "7 天(总计)") return "每周";
	if (leaf === "Daily Limits") return "每日";
	const parenIdx = leaf.indexOf("(");
	if (parenIdx > 0) {
		const trimmed = leaf.slice(0, parenIdx).trim();
		if (trimmed.length > 0) return trimmed;
	}
	return leaf;
}

export function hasSingleAccountDotPrefix(
	windows: readonly QuotaWindow[],
): boolean {
	const prefixes = new Set<string>();
	for (const w of windows) {
		const parts = w.label
			.split(" · ")
			.map((p) => p.trim())
			.filter(Boolean);
		if (parts.length < 2) return false;
		prefixes.add(parts.slice(0, -1).join(" · "));
	}
	return prefixes.size === 1;
}

/** Shorten verbose window labels for compact TitleBar pills while keeping multi-account prefixes intact. */
export function compactWindowLabel(
	raw: string,
	resourceId?: string,
	omitAccountPrefix = false,
): string {
	const text = raw.trim();
	if (resourceId === "maso") {
		const mapped = MASO_SHORT_WINDOW_NAMES[text];
		if (mapped) return mapped;
		if (text.includes("gpt-6.1-sol") || text.includes("gpt56_sol")) {
			return "Sol";
		}
	}
	const parts = text
		.split(" · ")
		.map((p) => p.trim())
		.filter(Boolean);
	if (parts.length >= 2) {
		const tail = shortenLeafWindowLabel(parts[parts.length - 1] ?? text);
		if (omitAccountPrefix) return tail;
		return [...parts.slice(0, -1), tail].join(" · ");
	}
	return shortenLeafWindowLabel(text);
}

export interface TitleBarQuotaSegment {
	key: string;
	window: QuotaWindow | null;
	/** Short label for this segment after the shared prefix, e.g. "5 小时", "7 天（总计）", or null when single auto window. */
	label: string | null;
	tooltip: string;
}

export interface TitleBarQuotaPill {
	key: string;
	resource: QuotaResource;
	/** Shared header text rendered once on the left of the pill, e.g. "Claude Code · 账号 1（住宅）" or "MASO". */
	header: string;
	segments: TitleBarQuotaSegment[];
	tooltip: string;
}

/** Extract longest common ` · `-delimited prefix shared by 2+ labels. */
function splitCommonDotPrefix(labels: string[]): {
	prefix: string | null;
	tails: string[];
} {
	if (labels.length < 2) return { prefix: null, tails: labels };
	const split = labels.map((l) =>
		l
			.split(" · ")
			.map((part) => part.trim())
			.filter(Boolean),
	);
	const minParts = Math.min(...split.map((parts) => parts.length));
	let sharedLen = 0;
	// Keep at least 1 trailing part per label so tails never collapse to empty.
	while (sharedLen < minParts - 1) {
		const candidate = split[0]?.[sharedLen];
		if (!candidate || !split.every((parts) => parts[sharedLen] === candidate)) {
			break;
		}
		sharedLen++;
	}
	if (sharedLen === 0) return { prefix: null, tails: labels };
	return {
		prefix: split[0]?.slice(0, sharedLen).join(" · ") ?? null,
		tails: split.map((parts) => parts.slice(sharedLen).join(" · ")),
	};
}

function findMatchingWindow(
	resource: QuotaResource,
	winId: string,
	winById: Map<string, QuotaWindow>,
): QuotaWindow | undefined {
	const exact = winById.get(winId);
	if (exact) return exact;
	// Fallback for MASO canonical IDs (`maso:gemini-4-carbon`) when cache still holds `maso:ep-...`
	if (resource.resource === "maso" && winId.startsWith("maso:")) {
		const targetKey = winId.slice("maso:".length).trim();
		if (targetKey) {
			return resource.windows.find((w) =>
				w.label
					.split(" · ")
					.map((p) => p.trim())
					.includes(targetKey),
			);
		}
	}
	return undefined;
}

export function canonicalWindowKey(
	resourceId: string,
	win: QuotaWindow,
): string {
	if (resourceId === "maso" && win.id.startsWith("maso:ep-")) {
		const first = win.label.split(" · ")[0]?.trim();
		if (first) return `maso:${first}`;
	}
	return win.id;
}

export function isWindowPinnedInList(
	resourceId: string,
	win: QuotaWindow,
	selectedIds: readonly string[],
): boolean {
	if (selectedIds.includes(win.id)) return true;
	const canonical = canonicalWindowKey(resourceId, win);
	if (selectedIds.includes(canonical)) return true;
	if (resourceId === "maso") {
		const tokens = win.label.split(" · ").map((p) => p.trim());
		return tokens.some((tok) => selectedIds.includes(`maso:${tok}`));
	}
	return false;
}

export function resolveTitleBarPills(
	resources: QuotaResource[],
	pinnedIds: readonly string[],
	pinnedWindows: Readonly<Record<string, readonly string[]>>,
): TitleBarQuotaPill[] {
	const byId = new Map(resources.map((r) => [r.resource, r]));
	const pills: TitleBarQuotaPill[] = [];

	for (const resourceId of pinnedIds) {
		const resource = byId.get(resourceId);
		if (!resource) continue;

		const selectedWindowIds = pinnedWindows[resourceId] ?? [];
		if (selectedWindowIds.length > 0) {
			const winById = new Map(resource.windows.map((w) => [w.id, w]));
			const matchedWindows: QuotaWindow[] = [];
			const seenWinIds = new Set<string>();
			for (const winId of selectedWindowIds) {
				const win = findMatchingWindow(resource, winId, winById);
				if (win && !seenWinIds.has(win.id)) {
					seenWinIds.add(win.id);
					matchedWindows.push(win);
				}
			}
			if (matchedWindows.length > 0) {
				const omitPrefix =
					resource.resource === "claude_code" &&
					hasSingleAccountDotPrefix(resource.windows);
				const shortLabels = matchedWindows.map((w) =>
					compactWindowLabel(w.label, resource.resource, omitPrefix),
				);
				const { prefix, tails } = splitCommonDotPrefix(shortLabels);
				const header = prefix ? `${resource.name} · ${prefix}` : resource.name;
				const segments: TitleBarQuotaSegment[] = matchedWindows.map((w, i) => ({
					key: w.id,
					window: w,
					label: tails[i] ?? shortLabels[i] ?? w.label,
					tooltip: `${resource.name} — ${w.label}`,
				}));
				pills.push({
					key: `${resource.resource}:${matchedWindows.map((w) => w.id).join(",")}`,
					resource,
					header,
					segments,
					tooltip: matchedWindows
						.map((w) => `${resource.name} — ${w.label}`)
						.join("\n"),
				});
				continue;
			}
		}

		// Auto fallback: lowest remaining window for this source
		const fallback = primaryWindow(resource);
		pills.push({
			key: resource.resource,
			resource,
			header: resource.name,
			segments: [
				{
					key: fallback?.id ?? "auto",
					window: fallback,
					label: null,
					tooltip: fallback
						? `${resource.name} — ${fallback.label}（自动取最低额度窗口）`
						: resource.name,
				},
			],
			tooltip: fallback
				? `${resource.name} — ${fallback.label}（自动取最低额度窗口）`
				: resource.name,
		});
	}

	return pills;
}

export function formatResetCountdown(resetsAt?: string | null): string | null {
	if (!resetsAt) return null;
	const target = Date.parse(resetsAt);
	if (Number.isNaN(target)) return null;
	const diffSec = Math.floor((target - Date.now()) / 1000);
	if (diffSec <= 0) return "即将重置";
	const days = Math.floor(diffSec / 86400);
	const hours = Math.floor((diffSec % 86400) / 3600);
	const mins = Math.floor((diffSec % 3600) / 60);
	if (days > 0) return `${days}d ${hours}h`;
	if (hours > 0) return `${hours}h ${mins}m`;
	return `${mins}m`;
}

export function formatUpdatedAgo(resources: QuotaResource[]): string {
	let latest = 0;
	for (const r of resources) {
		if (r.lastSuccessAt && r.lastSuccessAt > latest) {
			latest = r.lastSuccessAt;
		}
	}
	if (!latest) return "";
	const secAgo = Math.max(0, Math.floor(Date.now() / 1000 - latest));
	if (secAgo < 60) return `${secAgo}s 前`;
	if (secAgo < 3600) return `${Math.floor(secAgo / 60)}m 前`;
	return `${Math.floor(secAgo / 3600)}h 前`;
}
