import { env } from "@/lib/env";
import {
	type DayPlan,
	type DayRecord,
	dayPlanOf,
	type PlanItem,
} from "./dailyPlan";

export const planUrl = (query = "") =>
	`${env.EXPO_PUBLIC_API_URL.replace(/\/$/, "")}/api/daily-plan${query ? `?${query}` : ""}`;

export async function fetchDayPlan(date: string | null): Promise<DayPlan> {
	const res = await fetch(planUrl(`view=day${date ? `&date=${date}` : ""}`));
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return dayPlanOf(await res.json());
}

export async function postPlan(
	body: Record<string, unknown>,
): Promise<{ day: DayRecord; projects?: PlanItem[] }> {
	const res = await fetch(planUrl(), {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return res.json();
}
