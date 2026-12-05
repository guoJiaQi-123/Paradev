import { describe, expect, it } from "bun:test";
import { planArchiveSync } from "./planArchiveSync";

const set = (...ids: string[]) => new Set(ids);

describe("planArchiveSync", () => {
	it("first pass unites both sides", () => {
		const plan = planArchiveSync({
			local: set("a"),
			server: set("b"),
			known: set("a", "b"),
			previous: null,
		});
		expect(plan.archive).toEqual(["a"]);
		expect(plan.hide).toEqual(["b"]);
		expect(plan.restore).toEqual([]);
		expect(plan.show).toEqual([]);
		expect(new Set(plan.next.local)).toEqual(set("a", "b"));
		expect(new Set(plan.next.server)).toEqual(set("a", "b"));
	});

	it("passes each side's change to the other, never reverting it", () => {
		const previous = { local: ["a", "b"], server: ["a", "b"] };
		// Restored here: tell the devbox.
		expect(
			planArchiveSync({
				local: set("b"),
				server: set("a", "b"),
				known: set("a", "b"),
				previous,
			}).restore,
		).toEqual(["a"]);
		// Restored on the phone: show it here.
		expect(
			planArchiveSync({
				local: set("a", "b"),
				server: set("b"),
				known: set("a", "b"),
				previous,
			}).show,
		).toEqual(["a"]);
	});

	it("settles: a second pass with the result changes nothing", () => {
		const first = planArchiveSync({
			local: set("a"),
			server: set("b"),
			known: set("a", "b"),
			previous: null,
		});
		const second = planArchiveSync({
			local: set(...first.next.local),
			server: set(...first.next.server),
			known: set("a", "b"),
			previous: first.next,
		});
		expect([second.archive, second.restore, second.hide, second.show]).toEqual([
			[],
			[],
			[],
			[],
		]);
	});

	it("retries an archive whose workspace it cannot place yet", () => {
		const first = planArchiveSync({
			local: set(),
			server: set("x"),
			known: set(),
			previous: null,
		});
		expect(first.hide).toEqual([]);
		expect(first.next.server).toEqual([]);
		expect(
			planArchiveSync({
				local: set(),
				server: set("x"),
				known: set("x"),
				previous: first.next,
			}).hide,
		).toEqual(["x"]);
	});
});
