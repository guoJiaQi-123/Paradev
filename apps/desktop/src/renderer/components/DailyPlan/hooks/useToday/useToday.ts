import { useNow } from "renderer/hooks/useNow";
import { todayBeijing } from "../../types";

const TICK_MS = 60_000;

/** Today's Beijing date. It changes at midnight while the app stays open. */
export function useToday(): string {
	return todayBeijing(useNow(TICK_MS));
}
