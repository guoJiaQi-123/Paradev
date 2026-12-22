import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { unstable_doesMiddlewareMatch as doesProxyMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import proxy, { config } from "./proxy";

function allowedOrigin(origin: string) {
	const response = proxy(
		new NextRequest("https://api.test/api/trpc/user.me", {
			method: "OPTIONS",
			headers: { origin },
		}),
	);
	return response.headers.get("Access-Control-Allow-Origin");
}

describe("API CORS", () => {
	test("admits the configured web origin and its twin on the other root domain", () => {
		expect(allowedOrigin("https://app.superset.sh")).toBe(
			"https://app.superset.sh",
		);
		expect(allowedOrigin("https://app.paradev.com")).toBe(
			"https://app.paradev.com",
		);
	});

	test("refuses a lookalike origin", () => {
		expect(allowedOrigin("https://app.paradev.com.evil.example")).toBe("");
	});
});

describe("queue and vendor routes", () => {
	const CHECKS_ITS_CALLER = new Set([
		"[...unmatched]",
		"agent",
		"auth",
		"connectors",
		"daily-plan",
		"desktop",
		"health",
		"mobile",
		"model-display",
		"projects",
		"proxy",
		"tasks",
		"trpc",
		"v2",
		"widget-summary",
		"workspace-archive",
	]);

	test("every other API folder goes through the proxy, which can close it", () => {
		const folders = readdirSync(join(import.meta.dir, "app/api"), {
			withFileTypes: true,
		})
			.filter((entry) => entry.isDirectory())
			.map((entry) => entry.name)
			.filter((name) => !CHECKS_ITS_CALLER.has(name));
		expect(folders.length).toBeGreaterThan(0);
		for (const name of folders) {
			const url = `https://api.test/api/${name}/run`;
			expect([name, doesProxyMatch({ config, nextConfig: {}, url })]).toEqual([
				name,
				true,
			]);
			expect([
				name,
				proxy(new NextRequest(url)).headers.has("Access-Control-Allow-Origin"),
			]).toEqual([name, false]);
		}
	});
});
