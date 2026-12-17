import { afterEach, describe, expect, test } from "bun:test";
import { clipOffset, restoreClipped, revealClipped } from "./revealClipped";

function box(left: number, right: number) {
	return { left, right };
}

/** A one-line box that clips its text, as a truncated tool title does. */
function clippedLine(width: number, textWidth: number) {
	const viewport = document.createElement("div");
	const line = document.createElement("span");
	const text = document.createTextNode("hidden hit");
	line.appendChild(text);
	viewport.appendChild(line);
	document.body.appendChild(viewport);
	Object.defineProperty(line, "clientWidth", { value: width });
	Object.defineProperty(line, "scrollWidth", { value: textWidth });
	line.getBoundingClientRect = () =>
		({ left: 0, right: width }) as unknown as DOMRect;
	const range = document.createRange();
	range.selectNodeContents(text);
	range.getBoundingClientRect = () =>
		({
			left: textWidth - 40 - line.scrollLeft,
			right: textWidth - line.scrollLeft,
		}) as unknown as DOMRect;
	return { viewport, line, range };
}

afterEach(() => {
	document.body.innerHTML = "";
});

describe("clipOffset", () => {
	test("is zero when the hit already sits clear of both edges", () => {
		expect(clipOffset(box(60, 100), box(0, 200), 20)).toBe(0);
	});

	test("scrolls forward to bring a hit past the right edge into view", () => {
		expect(clipOffset(box(300, 340), box(0, 200), 20)).toBe(160);
	});

	test("scrolls back for a hit before the left edge", () => {
		expect(clipOffset(box(-50, -10), box(0, 200), 20)).toBe(-70);
	});

	test("keeps a narrow box from demanding more room than it has", () => {
		expect(clipOffset(box(90, 110), box(0, 40), 20)).toBe(80);
	});

	test("shows the start of a hit too long to fit", () => {
		expect(clipOffset(box(100, 900), box(0, 200), 20)).toBe(80);
	});
});

describe("revealClipped", () => {
	test("scrolls a clipping line and reports where it was", () => {
		const { viewport, line, range } = clippedLine(100, 500);
		line.style.textOverflow = "ellipsis";
		const moved = revealClipped(range, viewport, 20);
		expect(moved).toEqual([
			{ element: line, scrollLeft: 0, textOverflow: "ellipsis" },
		]);
		expect(line.scrollLeft).toBe(420);
		expect(line.style.textOverflow).toBe("clip");
		restoreClipped(moved);
		expect(line.scrollLeft).toBe(0);
		expect(line.style.textOverflow).toBe("ellipsis");
	});

	test("leaves a line that does not clip alone", () => {
		const { viewport, line, range } = clippedLine(500, 500);
		expect(revealClipped(range, viewport, 20)).toEqual([]);
		expect(line.scrollLeft).toBe(0);
	});
});
