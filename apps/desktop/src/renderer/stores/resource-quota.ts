import { ALLOWED_QUOTA_SOURCES } from "shared/quota-sources";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export const RESOURCE_QUOTA_STORAGE_KEY = "resource-quota-preferences-v1";

export const DEFAULT_PINNED_RESOURCES = ["maso", "claude_code", "llmbox"];

export const DEFAULT_PINNED_WINDOWS: Record<string, string[]> = {
	maso: ["maso:gemini-4-carbon", "maso:gemini-4-neon", "maso:gpt-6-astra"],
};

const LEGACY_MASO_EP_TO_CANONICAL: Record<string, string> = {
	"maso:ep-20261117170538-gjdcp": "maso:gemini-4-carbon",
	"maso:ep-20261119211217-m6bh6": "maso:gemini-4-neon",
	"maso:ep-20261112202608-ktzs4": "maso:gpt-6-astra",
};

const ALLOWED_SOURCE_SET = new Set<string>(ALLOWED_QUOTA_SOURCES);
const MAX_PINNED_WINDOWS_PER_SOURCE = 24;

function sanitizeSourceList(
	raw: unknown,
	fallback: readonly string[],
): string[] {
	if (!Array.isArray(raw)) return [...fallback];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const item of raw) {
		if (typeof item !== "string") continue;
		if (!ALLOWED_SOURCE_SET.has(item) || seen.has(item)) continue;
		seen.add(item);
		out.push(item);
	}
	return out;
}

function sanitizePinnedWindows(raw: unknown): Record<string, string[]> {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
	const out: Record<string, string[]> = {};
	for (const [source, list] of Object.entries(raw as Record<string, unknown>)) {
		if (!ALLOWED_SOURCE_SET.has(source) || !Array.isArray(list)) continue;
		const seen = new Set<string>();
		const cleaned: string[] = [];
		for (const winId of list) {
			if (typeof winId !== "string") continue;
			const mapped = LEGACY_MASO_EP_TO_CANONICAL[winId] ?? winId.trim();
			if (!mapped || mapped.length > 128 || seen.has(mapped)) continue;
			seen.add(mapped);
			cleaned.push(mapped);
			if (cleaned.length >= MAX_PINNED_WINDOWS_PER_SOURCE) break;
		}
		if (cleaned.length > 0) {
			out[source] = cleaned;
		}
	}
	return out;
}

export function sanitizeResourceQuotaState(persisted: unknown) {
	const p = (persisted ?? {}) as Record<string, unknown>;
	return {
		order: sanitizeSourceList(p.order, []),
		collapsedIds: sanitizeSourceList(p.collapsedIds, []),
		expandedModelIds: sanitizeSourceList(p.expandedModelIds, ["maso"]),
		pinnedIds: Array.isArray(p.pinnedIds)
			? sanitizeSourceList(p.pinnedIds, DEFAULT_PINNED_RESOURCES)
			: [...DEFAULT_PINNED_RESOURCES],
		pinnedWindows:
			p.pinnedWindows !== undefined
				? sanitizePinnedWindows(p.pinnedWindows)
				: {
						maso: [...(DEFAULT_PINNED_WINDOWS.maso ?? [])],
					},
		showUsed: typeof p.showUsed === "boolean" ? p.showUsed : false,
	};
}

interface ResourceQuotaPreferencesState {
	order: string[];
	collapsedIds: string[];
	expandedModelIds: string[];
	pinnedIds: string[];
	/** Per-resource pinned window IDs for the TitleBar. Absent or empty means auto (lowest remaining window). */
	pinnedWindows: Record<string, string[]>;
	showUsed: boolean;
	/** Non-persisted: active in-flight refresh keys ("__all__" or resource IDs), shared across TitleBar / Rail / Board. */
	activeRefreshKeys: string[];
	setOrder: (order: string[]) => void;
	toggleCollapsed: (id: string) => void;
	setAllCollapsed: (ids: string[], collapsed: boolean) => void;
	toggleModelsExpanded: (id: string) => void;
	togglePinned: (id: string) => void;
	movePinned: (id: string, delta: -1 | 1) => void;
	togglePinnedWindow: (
		resourceId: string,
		windowId: string,
		validKeys?: readonly string[],
	) => void;
	clearPinnedWindows: (resourceId: string) => void;
	toggleShowUsed: () => void;
	resetTitleBarConfig: () => void;
	resetLayout: () => void;
	beginRefreshKey: (key: string) => void;
	endRefreshKey: (key: string) => void;
}

export const useResourceQuotaStore = create<ResourceQuotaPreferencesState>()(
	persist(
		(set) => ({
			order: [],
			collapsedIds: [],
			expandedModelIds: ["maso"],
			pinnedIds: DEFAULT_PINNED_RESOURCES,
			pinnedWindows: DEFAULT_PINNED_WINDOWS,
			showUsed: false,
			activeRefreshKeys: [],
			setOrder: (order) => set({ order: sanitizeSourceList(order, []) }),
			toggleCollapsed: (id) =>
				set((s) => ({
					collapsedIds: s.collapsedIds.includes(id)
						? s.collapsedIds.filter((item) => item !== id)
						: [...s.collapsedIds, id],
				})),
			setAllCollapsed: (ids, collapsed) =>
				set({
					collapsedIds: collapsed ? sanitizeSourceList(ids, []) : [],
				}),
			toggleModelsExpanded: (id) =>
				set((s) => ({
					expandedModelIds: s.expandedModelIds.includes(id)
						? s.expandedModelIds.filter((item) => item !== id)
						: [...s.expandedModelIds, id],
				})),
			togglePinned: (id) =>
				set((s) => {
					const exists = s.pinnedIds.includes(id);
					if (exists) {
						const { [id]: _removed, ...restWindows } = s.pinnedWindows;
						return {
							pinnedIds: s.pinnedIds.filter((item) => item !== id),
							pinnedWindows: restWindows,
						};
					}
					return { pinnedIds: [...s.pinnedIds, id] };
				}),
			movePinned: (id, delta) =>
				set((s) => {
					const idx = s.pinnedIds.indexOf(id);
					const nextIdx = idx + delta;
					if (idx === -1 || nextIdx < 0 || nextIdx >= s.pinnedIds.length) {
						return s;
					}
					const next = [...s.pinnedIds];
					const [moved] = next.splice(idx, 1);
					if (moved !== undefined) next.splice(nextIdx, 0, moved);
					return { pinnedIds: next };
				}),
			togglePinnedWindow: (resourceId, windowId, validKeys) =>
				set((s) => {
					const rawCurrent = s.pinnedWindows[resourceId] ?? [];
					const validSet = validKeys ? new Set(validKeys) : null;
					const current = validSet
						? rawCurrent.filter((k) => validSet.has(k))
						: rawCurrent;
					const exists = current.includes(windowId);
					const nextList = exists
						? current.filter((id) => id !== windowId)
						: [...current, windowId];
					const nextPinnedIds =
						!exists && !s.pinnedIds.includes(resourceId)
							? [...s.pinnedIds, resourceId]
							: s.pinnedIds;
					const nextPinnedWindows = { ...s.pinnedWindows };
					if (nextList.length === 0) {
						delete nextPinnedWindows[resourceId];
					} else {
						nextPinnedWindows[resourceId] = nextList;
					}
					return {
						pinnedIds: nextPinnedIds,
						pinnedWindows: nextPinnedWindows,
					};
				}),
			clearPinnedWindows: (resourceId) =>
				set((s) => {
					const next = { ...s.pinnedWindows };
					delete next[resourceId];
					return { pinnedWindows: next };
				}),
			toggleShowUsed: () => set((s) => ({ showUsed: !s.showUsed })),
			resetTitleBarConfig: () =>
				set({
					pinnedIds: DEFAULT_PINNED_RESOURCES,
					pinnedWindows: DEFAULT_PINNED_WINDOWS,
				}),
			resetLayout: () =>
				set({
					order: [],
					collapsedIds: [],
					expandedModelIds: ["maso"],
					pinnedIds: DEFAULT_PINNED_RESOURCES,
					pinnedWindows: DEFAULT_PINNED_WINDOWS,
				}),
			beginRefreshKey: (key) =>
				set((s) => ({
					activeRefreshKeys: [...s.activeRefreshKeys, key],
				})),
			endRefreshKey: (key) =>
				set((s) => {
					const idx = s.activeRefreshKeys.indexOf(key);
					if (idx === -1) return s;
					const next = [...s.activeRefreshKeys];
					next.splice(idx, 1);
					return { activeRefreshKeys: next };
				}),
		}),
		{
			name: RESOURCE_QUOTA_STORAGE_KEY,
			version: 4,
			partialize: (s) => ({
				order: s.order,
				collapsedIds: s.collapsedIds,
				expandedModelIds: s.expandedModelIds,
				pinnedIds: s.pinnedIds,
				pinnedWindows: s.pinnedWindows,
				showUsed: s.showUsed,
			}),
			migrate: (persisted, version) => {
				const sanitized = sanitizeResourceQuotaState(persisted);
				if (
					version < 3 &&
					!(
						sanitized.pinnedWindows.maso &&
						sanitized.pinnedWindows.maso.length > 0
					)
				) {
					sanitized.pinnedWindows.maso = [
						...(DEFAULT_PINNED_WINDOWS.maso ?? []),
					];
				}
				return sanitized;
			},
			merge: (persisted, current) => ({
				...current,
				...sanitizeResourceQuotaState(persisted),
				activeRefreshKeys: current.activeRefreshKeys,
			}),
		},
	),
);
