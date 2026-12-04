import { describe, expect, test } from "bun:test";
import { withoutTab, withTabs } from "./sessionTabsStore";

describe("session tabs", () => {
	test("opening keeps order, skips duplicates, and caps the strip", () => {
		expect(withTabs(["a", "b"], ["b", "c", "a", "d"])).toEqual([
			"a",
			"b",
			"c",
			"d",
		]);
		const many = Array.from({ length: 30 }, (_, i) => `w${i}`);
		const capped = withTabs([], many);
		expect(capped).toHaveLength(24);
		expect(capped.at(-1)).toBe("w29");
	});

	test("closing shows the tab that slid into its place, else the one before", () => {
		expect(withoutTab(["a", "b", "c"], "b")).toEqual({
			ids: ["a", "c"],
			next: "c",
		});
		expect(withoutTab(["a", "b", "c"], "c")).toEqual({
			ids: ["a", "b"],
			next: "b",
		});
		expect(withoutTab(["a"], "a")).toEqual({ ids: [], next: null });
		expect(withoutTab(["a"], "x")).toEqual({ ids: ["a"], next: null });
	});
});
