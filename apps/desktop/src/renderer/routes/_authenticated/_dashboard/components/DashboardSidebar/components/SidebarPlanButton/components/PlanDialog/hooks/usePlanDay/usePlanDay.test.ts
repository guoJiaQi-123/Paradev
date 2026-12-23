import { afterEach, expect, jest, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { usePlanDay } from "./usePlanDay";

afterEach(() => {
	jest.useRealTimers();
});

test("an open dialog keeps its day past midnight, and moves on when it closes", () => {
	jest.useFakeTimers({ now: new Date("2026-12-22T15:59:30Z") });
	const { result, rerender, unmount } = renderHook(
		({ open }) => usePlanDay(open),
		{ initialProps: { open: true } },
	);
	act(() => jest.advanceTimersByTime(60_000));
	expect(result.current).toBe("2026-12-22");
	rerender({ open: false });
	expect(result.current).toBe("2026-12-23");
	unmount();
});
