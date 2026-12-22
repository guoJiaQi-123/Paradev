import { expect, test } from "bun:test";
import { DEV_PASSWORD, seededPasswordFor } from "./dev-credentials";

test("only an API on this machine gets the seeded password", () => {
	expect(seededPasswordFor("http://localhost:3001")).toBe(DEV_PASSWORD);
	expect(seededPasswordFor("http://127.0.0.1:3001/")).toBe(DEV_PASSWORD);
	expect(seededPasswordFor("http://192.168.1.20:3001")).toBeNull();
	expect(seededPasswordFor("http://localhost.example.com")).toBeNull();
	expect(seededPasswordFor("not a url")).toBeNull();
});
