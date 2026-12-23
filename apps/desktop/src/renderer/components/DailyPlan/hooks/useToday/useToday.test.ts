import { afterEach, expect, jest, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { useToday } from "./useToday";

afterEach(() => {
	jest.useRealTimers();
});

test("the date changes at Beijing midnight without a new render from the caller", () => {
	jest.useFakeTimers({ now: new Date("2026-12-22T15:59:30Z") });
	const { result, unmount } = renderHook(() => useToday());
	expect(result.current).toBe("2026-12-22");
	act(() => jest.advanceTimersByTime(60_000));
	expect(result.current).toBe("2026-12-23");
	unmount();
});
