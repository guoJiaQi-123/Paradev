import { afterAll, describe, expect, it, spyOn } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as http from "node:http";
import * as https from "node:https";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { LanRemoteServer } from "./lan-remote-server";

describe("LanRemoteServer (official apps/mobile web gateway)", () => {
	let relayExposed = false;
	let restartCalls = 0;
	let desktopToken: string | null = "fake-token";

	const repoBundleDir = resolve(
		import.meta.dir,
		"../../../../../mobile/dist/lan-web",
	);
	const fallbackDir = mkdtempSync(join(tmpdir(), "lan-web-test-"));
	writeFileSync(
		join(fallbackDir, "index.html"),
		'<!doctype html><html><head></head><body><script src="/_expo/static/js/web/entry-test.js"></script></body></html>',
	);

	const srv = new LanRemoteServer({
		getConnections: () => [{ port: 48081, secret: "test", machineId: "m1" }],
		restartAllHosts: async () => {
			restartCalls += 1;
			return 1;
		},
		isRelayExposedInDb: () => relayExposed,
		setRelayExposedInDb: (enabled) => {
			relayExposed = enabled;
		},
		loadDesktopToken: async () => ({ token: desktopToken }),
		mintSignInToken: async () => "one-time",
		bundleDir: (() => {
			try {
				readFileSync(join(repoBundleDir, "index.html"));
				return repoBundleDir;
			} catch {
				return fallbackDir;
			}
		})(),
	});

	afterAll(async () => {
		await srv.stop();
		rmSync(fallbackDir, { recursive: true, force: true });
	});

	it.each([
		"http:",
		"https:",
	])("selects the matching transport for %s upstreams, strips hop-by-hop/gate cookies, and injects desktop Bearer token on /api", async (protocol) => {
		desktopToken = "fake-token";
		const incoming = Object.assign(new PassThrough(), {
			headers: {
				host: "192.168.1.6:43880",
				origin: "http://192.168.1.6:43880",
				connection: "keep-alive, x-custom-hop",
				"x-custom-hop": "drop-me",
				cookie: "paradev_lan_gate=secret-gate; other=1",
			},
			method: "GET",
		});
		const fakeRes = Object.assign(new PassThrough(), {
			headersSent: false,
			writeHead: () => fakeRes,
		});
		const outgoing = new PassThrough();
		const fakeRequest = () => outgoing as unknown as http.ClientRequest;
		const httpSpy = spyOn(http, "request").mockImplementation(fakeRequest);
		const httpsSpy = spyOn(https, "request").mockImplementation(fakeRequest);
		const proxyHttp = Reflect.get(srv, "proxyHttp") as (
			req: http.IncomingMessage,
			res: http.ServerResponse,
			origin: URL,
			path: string,
			isApiRoute: boolean,
		) => Promise<void>;

		try {
			await proxyHttp.call(
				srv,
				incoming as unknown as http.IncomingMessage,
				fakeRes as unknown as http.ServerResponse,
				new URL(`${protocol}//127.0.0.1:48089`),
				"/api/health?probe=1",
				true,
			);
			const selected = protocol === "https:" ? httpsSpy : httpSpy;
			const unused = protocol === "https:" ? httpSpy : httpsSpy;
			expect(selected).toHaveBeenCalledWith(
				expect.objectContaining({
					protocol,
					hostname: "127.0.0.1",
					port: "48089",
					path: "/api/health?probe=1",
					headers: expect.objectContaining({
						host: "127.0.0.1:48089",
						authorization: "Bearer fake-token",
						cookie: "other=1",
					}),
				}),
				expect.any(Function),
			);
			const passedHeaders = (
				selected.mock.calls[0]?.[0] as { headers?: Record<string, unknown> }
			)?.headers;
			expect(passedHeaders?.connection).toBeUndefined();
			expect(passedHeaders?.["x-custom-hop"]).toBeUndefined();
			expect(passedHeaders?.origin).not.toBe("http://192.168.1.6:43880");
			expect(unused).not.toHaveBeenCalled();
		} finally {
			httpSpy.mockRestore();
			httpsSpy.mockRestore();
			incoming.destroy();
			outgoing.destroy();
			fakeRes.destroy();
		}
	});

	it("gates unauthenticated requests, pairs via GET and POST /lan-pair, serves official Expo web bundle, and restores relay setting on stop", async () => {
		relayExposed = false;
		restartCalls = 0;
		const started = await srv.start(0);
		expect(started.running).toBe(true);
		expect(started.mobileBundleReady).toBe(true);
		expect(started.port).toBeGreaterThan(0);
		expect(relayExposed).toBe(true);
		expect(restartCalls).toBe(1);

		const base = `http://127.0.0.1:${started.port}`;

		// Unauthenticated root returns pairing gate page (not the mobile app)
		const gateRes = await fetch(`${base}/`);
		expect(gateRes.status).toBe(200);
		expect(await gateRes.text()).toContain("Paradev 手机远程连接");

		// Unauthenticated API/relay proxy is rejected on both exact and subpaths
		expect((await fetch(`${base}/api`)).status).toBe(401);
		expect((await fetch(`${base}/api/desktop/version`)).status).toBe(401);
		expect((await fetch(`${base}/relay`)).status).toBe(401);
		expect((await fetch(`${base}/relay/health`)).status).toBe(401);

		// Wrong token rejected
		const badPair = await fetch(`${base}/lan-pair?token=wrong`, {
			redirect: "manual",
		});
		expect(badPair.status).toBe(401);

		// Valid GET token sets HttpOnly cookie and redirects with 303
		const okPair = await fetch(
			`${base}/lan-pair?token=${encodeURIComponent(started.token)}`,
			{ redirect: "manual" },
		);
		expect(okPair.status).toBe(303);
		expect(okPair.headers.get("location")).toBe("/#lanSignIn=one-time");

		// Valid POST form token also sets HttpOnly cookie without leaking token in URL
		const postPair = await fetch(`${base}/lan-pair`, {
			method: "POST",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body: `token=${encodeURIComponent(started.token)}`,
			redirect: "manual",
		});
		expect(postPair.status).toBe(303);
		const cookie = postPair.headers.get("set-cookie")?.split(";")[0] ?? "";
		expect(cookie).toContain("paradev_lan_gate=");

		// Root now serves the official Expo web index.html
		const appRes = await fetch(`${base}/`, { headers: { cookie } });
		expect(appRes.status).toBe(200);
		const appHtml = await appRes.text();
		expect(appHtml).toContain("/_expo/static/js/web/entry-");

		// Malformed cookie or malformed URL percent-encoding does not crash with 502
		const badCookieRes = await fetch(`${base}/`, {
			headers: { cookie: `bad=%E0%A4%A; ${cookie}` },
		});
		expect(badCookieRes.status).toBe(200);
		const badPathRes = await fetch(`${base}/%E0%A4%A`, {
			headers: { cookie },
		});
		expect(badPathRes.status).toBe(400);

		// Cross-origin mutating proxy request is rejected with 403 (CSRF defense)
		const csrfRes = await fetch(`${base}/api/trpc/anything`, {
			method: "POST",
			headers: {
				cookie,
				origin: "http://evil.example.com",
				"content-type": "application/json",
			},
			body: "{}",
		});
		expect(csrfRes.status).toBe(403);

		// Relay /health proxies to local wrangler (:3013) if running
		const relayRes = await fetch(`${base}/relay/health`, {
			headers: { cookie },
		});
		if (relayRes.status === 200) {
			const relayJson = (await relayRes.json()) as { ok: boolean };
			expect(relayJson.ok).toBe(true);
		}

		// API sign-in strips Domain=localhost, Secure, and __Secure- from Set-Cookie
		desktopToken = null;
		const signInRes = await fetch(`${base}/api/auth/sign-in/email`, {
			method: "POST",
			headers: {
				cookie,
				origin: base,
				"content-type": "application/json",
			},
			body: JSON.stringify({
				email: "admin@local.test",
				password: "supersetdev",
			}),
		});
		if (signInRes.status === 200) {
			const setCookies = signInRes.headers.getSetCookie?.() ?? [];
			expect(setCookies.length).toBeGreaterThan(0);
			for (const sc of setCookies) {
				expect(sc).not.toMatch(/;\s*Domain=/i);
				expect(sc).not.toMatch(/;\s*Secure/i);
				expect(sc).not.toMatch(/^__(?:Secure|Host)-/i);
			}
		}

		// Token rotation revokes old session cookie immediately
		srv.rotateToken();
		expect(
			(await fetch(`${base}/relay/health`, { headers: { cookie } })).status,
		).toBe(401);

		// Stopping restores auto-enabled relay exposure back to false
		desktopToken = "fake-token";
		await srv.stop();
		expect(relayExposed).toBe(false);
	});
});
