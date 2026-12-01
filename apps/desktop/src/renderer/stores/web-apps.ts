import { create } from "zustand";
import { persist } from "zustand/middleware";

export const WEB_APPS_STORAGE_KEY = "{{SECRET_0i0381v5}}";

export const MAX_CUSTOM_WEB_APPS = 20;
export const MAX_WEB_APP_LABEL_LENGTH = 64;
export const MAX_WEB_APP_URL_LENGTH = 2048;

export type WebAppIconKey =
	| "globe"
	| "bird"
	| "history"
	| "terminal"
	| "database"
	| "book"
	| "layout"
	| "cpu";

export interface CustomWebApp {
	id: string;
	label: string;
	url: string;
	icon: WebAppIconKey;
}

export function normalizeWebAppUrl(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed || trimmed.length > MAX_WEB_APP_URL_LENGTH) return null;
	const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
		? trimmed
		: `http://${trimmed}`;
	try {
		const parsed = new URL(candidate);
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
			return null;
		}
		if (parsed.href.length > MAX_WEB_APP_URL_LENGTH) return null;
		return parsed.href;
	} catch {
		return null;
	}
}

export function sanitizeCustomWebApps(raw: unknown): CustomWebApp[] {
	if (!Array.isArray(raw)) return [];
	const seen = new Set<string>();
	const validIcons = new Set<WebAppIconKey>([
		"globe",
		"bird",
		"history",
		"terminal",
		"database",
		"book",
		"layout",
		"cpu",
	]);
	const result: CustomWebApp[] = [];
	for (const item of raw) {
		if (result.length >= MAX_CUSTOM_WEB_APPS) break;
		if (!item || typeof item !== "object") continue;
		const rec = item as Record<string, unknown>;
		const id = typeof rec.id === "string" ? rec.id.trim().slice(0, 64) : "";
		const label =
			typeof rec.label === "string"
				? rec.label.trim().slice(0, MAX_WEB_APP_LABEL_LENGTH)
				: "";
		const url =
			typeof rec.url === "string" ? normalizeWebAppUrl(rec.url) : null;
		const icon =
			typeof rec.icon === "string" && validIcons.has(rec.icon as WebAppIconKey)
				? (rec.icon as WebAppIconKey)
				: "globe";
		if (!id || !label || !url || seen.has(id)) continue;
		seen.add(id);
		result.push({ id, label, url, icon });
	}
	return result;
}

interface WebAppsState {
	customApps: CustomWebApp[];
	addApp: (input: {
		label: string;
		url: string;
		icon: WebAppIconKey;
	}) => CustomWebApp | null;
	updateApp: (
		id: string,
		patch: { label: string; url: string; icon: WebAppIconKey },
	) => boolean;
	removeApp: (id: string) => void;
}

export const useWebAppsStore = create<WebAppsState>()(
	persist(
		(set, get) => ({
			customApps: [],
			addApp: ({ label, url, icon }) => {
				if (get().customApps.length >= MAX_CUSTOM_WEB_APPS) return null;
				const cleanLabel = label.trim().slice(0, MAX_WEB_APP_LABEL_LENGTH);
				const normalizedUrl = normalizeWebAppUrl(url);
				if (!cleanLabel || !normalizedUrl) return null;
				const app: CustomWebApp = {
					id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
					label: cleanLabel,
					url: normalizedUrl,
					icon,
				};
				set((state) => ({ customApps: [...state.customApps, app] }));
				return app;
			},
			updateApp: (id, { label, url, icon }) => {
				const cleanLabel = label.trim().slice(0, MAX_WEB_APP_LABEL_LENGTH);
				const normalizedUrl = normalizeWebAppUrl(url);
				if (!cleanLabel || !normalizedUrl) return false;
				set((state) => ({
					customApps: state.customApps.map((item) =>
						item.id === id
							? { ...item, label: cleanLabel, url: normalizedUrl, icon }
							: item,
					),
				}));
				return true;
			},
			removeApp: (id) =>
				set((state) => ({
					customApps: state.customApps.filter((item) => item.id !== id),
				})),
		}),
		{
			name: WEB_APPS_STORAGE_KEY,
			version: 1,
			merge: (persisted, current) => ({
				...current,
				customApps: sanitizeCustomWebApps(
					(persisted as { customApps?: unknown } | null)?.customApps,
				),
			}),
		},
	),
);
