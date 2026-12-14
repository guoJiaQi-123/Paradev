import { expect, test } from "bun:test";
import { reviewState } from "./reviewState";

test("the review is due from 18:00 Beijing time until it is written", () => {
	expect(reviewState("", new Date("2026-12-14T09:59:00Z"))).toBe("later");
	expect(reviewState(" ", new Date("2026-12-14T10:00:00Z"))).toBe("due");
	expect(reviewState("写了", new Date("2026-12-14T10:00:00Z"))).toBe("written");
});
