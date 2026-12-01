import { describe, expect, it } from "bun:test";
import { parseServerInput } from "./parse-server-input";

describe("parseServerInput", () => {
	it("maps bare IP/host to standard local dev ports", () => {
		expect(parseServerInput("10.254.166.9")).toEqual({
			raw: "10.254.166.9",
			apiUrl: "http://10.254.166.9:3001",
			relayUrl: "http://10.254.166.9:3013",
			realtimeUrl: "http://10.254.166.9:3018",
			webUrl: "http://10.254.166.9:3000",
			pairToken: undefined,
		});
	});

	it("maps explicit :3001 API URL to sibling dev ports", () => {
		const res = parseServerInput("http://192.168.1.6:3001");
		expect(res?.apiUrl).toBe("http://192.168.1.6:3001");
		expect(res?.relayUrl).toBe("http://192.168.1.6:3013");
		expect(res?.realtimeUrl).toBe("http://192.168.1.6:3018");
		expect(res?.webUrl).toBe("http://192.168.1.6:3000");
	});

	it("maps single-port LAN gateway URL and extracts pair token", () => {
		const res = parseServerInput(
			"http://10.254.166.9:43880/lan-pair?token=abc123",
		);
		expect(res).toEqual({
			raw: "http://10.254.166.9:43880/lan-pair?token=abc123",
			apiUrl: "http://10.254.166.9:43880",
			relayUrl: "http://10.254.166.9:43880/relay",
			realtimeUrl: "http://10.254.166.9:43880/realtime",
			webUrl: "http://10.254.166.9:43880",
			pairToken: "abc123",
		});
	});

	it("rejects empty and non-http schemes", () => {
		expect(parseServerInput("")).toBeNull();
		expect(parseServerInput("   ")).toBeNull();
		expect(parseServerInput("javascript:alert(1)")).toBeNull();
	});
});
