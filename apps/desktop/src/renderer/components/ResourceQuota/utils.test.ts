import { describe, expect, test } from "bun:test";
import type { QuotaResource } from "lib/trpc/routers/resource-quota";
import { useResourceQuotaStore } from "renderer/stores/resource-quota";
import {
	canonicalWindowKey,
	compactWindowLabel,
	resolveTitleBarPills,
} from "./utils";

const makeResource = (
	partial: Partial<QuotaResource> & Pick<QuotaResource, "resource" | "name">,
): QuotaResource => ({
	status: "ok",
	windows: [],
	balances: [],
	stale: false,
	models: [],
	...partial,
});

describe("ResourceQuota utils & store regressions", () => {
	test("matches MASO canonical model keys even after Ark ep-... rotation", () => {
		const maso = makeResource({
			resource: "maso",
			name: "MASO",
			windows: [
				{
					id: "maso:ep-20269999999999-rotated",
					label: "gemini-4-carbon",
					remainingPct: 72,
				},
				{
					id: "maso:ep-20269999999999-neon",
					label: "gemini-4-neon",
					remainingPct: 88,
				},
			],
		});

		const firstWindow = maso.windows[0];
		if (!firstWindow) throw new Error("missing window fixture");
		expect(canonicalWindowKey("maso", firstWindow)).toBe(
			"maso:gemini-4-carbon",
		);
		const pills = resolveTitleBarPills([maso], ["maso"], {
			maso: ["maso:gemini-4-carbon", "maso:gemini-4-neon"],
		});
		expect(pills).toHaveLength(1);
		expect(pills[0]?.segments.map((s) => s.label)).toEqual(["Carbon", "Neon"]);
	});

	test("preserves distinct account prefixes for multi-account Claude Code while shortening leaf labels", () => {
		expect(
			compactWindowLabel("Work · 7 天（总计）", "claude_code", false),
		).toBe("Work · 每周");
		expect(
			compactWindowLabel("账号 1（住宅） · 7 天（总计）", "claude_code", true),
		).toBe("每周");

		const multiClaude = makeResource({
			resource: "claude_code",
			name: "Claude Code",
			windows: [
				{ id: "acc1:5h", label: "账号 1 · 5 小时", remainingPct: 80 },
				{ id: "acc1:7d", label: "账号 1 · 7 天（总计）", remainingPct: 65 },
				{ id: "acc2:7d", label: "Work · 7 天（总计）", remainingPct: 40 },
			],
		});

		// Same-account pair extracts shared account into pill header
		const sameAccPills = resolveTitleBarPills([multiClaude], ["claude_code"], {
			claude_code: ["acc1:5h", "acc1:7d"],
		});
		expect(sameAccPills[0]?.header).toBe("Claude Code · 账号 1");
		expect(sameAccPills[0]?.segments.map((s) => s.label)).toEqual([
			"5 小时",
			"每周",
		]);

		// Cross-account pair keeps each account prefix distinct
		const crossAccPills = resolveTitleBarPills([multiClaude], ["claude_code"], {
			claude_code: ["acc1:7d", "acc2:7d"],
		});
		expect(crossAccPills[0]?.header).toBe("Claude Code");
		expect(crossAccPills[0]?.segments.map((s) => s.label)).toEqual([
			"账号 1 · 每周",
			"Work · 每周",
		]);
	});

	test("resetTitleBarConfig restores TitleBar pins without wiping board order or collapsed cards", () => {
		useResourceQuotaStore.setState({
			order: ["llmbox", "maso"],
			collapsedIds: ["llmbox"],
			pinnedIds: [],
			pinnedWindows: {},
		});

		useResourceQuotaStore.getState().resetTitleBarConfig();
		const after = useResourceQuotaStore.getState();
		expect(after.order).toEqual(["llmbox", "maso"]);
		expect(after.collapsedIds).toEqual(["llmbox"]);
		expect(after.pinnedIds).toEqual(["maso", "claude_code", "llmbox"]);
	});
});
