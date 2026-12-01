import { describe, expect, test } from "bun:test";
import {
	MAX_CUSTOM_WEB_APPS,
	MAX_WEB_APP_URL_LENGTH,
	normalizeWebAppUrl,
	sanitizeCustomWebApps,
} from "./web-apps";

describe("normalizeWebAppUrl", () => {
	test("accepts http and https URLs and defaults host:port to http", () => {
		expect(normalizeWebAppUrl("http://127.0.0.1:3727")).toBe(
			"http://127.0.0.1:3727/",
		);
		expect(normalizeWebAppUrl("https://example.com/app")).toBe(
			"https://example.com/app",
		);
		expect(normalizeWebAppUrl("127.0.0.1:8080/dashboard")).toBe(
			"http://127.0.0.1:8080/dashboard",
		);
	});

	test("rejects empty, oversized, and non-http schemes", () => {
		expect(normalizeWebAppUrl("")).toBeNull();
		expect(normalizeWebAppUrl("   ")).toBeNull();
		expect(normalizeWebAppUrl("javascript:alert(1)")).toBeNull();
		expect(normalizeWebAppUrl("file:///etc/passwd")).toBeNull();
		expect(
			normalizeWebAppUrl(
				`https://example.com/${"a".repeat(MAX_WEB_APP_URL_LENGTH)}`,
			),
		).toBeNull();
	});
});

describe("sanitizeCustomWebApps", () => {
	test("drops invalid or duplicate items, defaults unknown icons, and caps count", () => {
		const cleaned = sanitizeCustomWebApps([
			{
				id: "app-1",
				label: "Grafana",
				url: "127.0.0.1:3000",
				icon: "unknown",
			},
			{
				id: "app-1",
				label: "Duplicate",
				url: "http://127.0.0.1:3001",
				icon: "globe",
			},
			{
				id: "bad-scheme",
				label: "Bad",
				url: "file:///tmp/x",
				icon: "globe",
			},
		]);
		expect(cleaned).toEqual([
			{
				id: "app-1",
				label: "Grafana",
				url: "http://127.0.0.1:3000/",
				icon: "globe",
			},
		]);

		const many = Array.from({ length: MAX_CUSTOM_WEB_APPS + 5 }, (_, i) => ({
			id: `app-${i}`,
			label: `App ${i}`,
			url: `http://127.0.0.1:${3000 + i}`,
			icon: "globe",
		}));
		expect(sanitizeCustomWebApps(many)).toHaveLength(MAX_CUSTOM_WEB_APPS);
	});
});
