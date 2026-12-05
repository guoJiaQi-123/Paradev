import { expect, test } from "bun:test";
import { shiftDate } from "./utils";

test("days shift across months, years and leap days", () => {
	expect(shiftDate("2026-12-05", 1)).toBe("2026-12-06");
	expect(shiftDate("2026-12-31", 1)).toBe("2027-01-01");
	expect(shiftDate("2026-03-01", -1)).toBe("2026-02-28");
	expect(shiftDate("2028-03-01", -1)).toBe("2028-02-29");
});
