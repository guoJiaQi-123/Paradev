import { useState } from "react";
import { useToday } from "renderer/components/DailyPlan/hooks/useToday";

/** Today, held while the dialog is open: a review started before midnight belongs to its own day. */
export function usePlanDay(open: boolean): string {
	const today = useToday();
	const [day, setDay] = useState(today);
	if (!open && day !== today) setDay(today);
	return day;
}
