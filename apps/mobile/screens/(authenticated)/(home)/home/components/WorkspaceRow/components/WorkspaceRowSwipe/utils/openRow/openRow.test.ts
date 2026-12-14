import { describe, expect, it, mock } from "bun:test";
import { rowClosed, rowOpening } from "./openRow";

describe("openRow", () => {
	it("closes the open row when another opens, but not itself", () => {
		const first = { close: mock(() => {}) };
		const second = { close: mock(() => {}) };
		rowOpening(first);
		rowOpening(first);
		expect(first.close).not.toHaveBeenCalled();
		rowOpening(second);
		expect(first.close).toHaveBeenCalledTimes(1);
		rowClosed(second);
		rowOpening(first);
		expect(second.close).not.toHaveBeenCalled();
		rowClosed(first);
	});
});
