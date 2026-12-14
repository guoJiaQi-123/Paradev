const REVIEW_HOUR = 18;

export type ReviewState = "written" | "due" | "later";

/** Whether today's review is written, due (Beijing evening), or not due yet. */
export function reviewState(
	reviewNote: string | undefined,
	now: Date = new Date(),
): ReviewState {
	if (reviewNote?.trim()) return "written";
	const beijingHour = (now.getUTCHours() + 8) % 24;
	return beijingHour >= REVIEW_HOUR ? "due" : "later";
}
