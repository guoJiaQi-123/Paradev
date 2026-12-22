import { apiFetch } from "@/lib/apiFetch";
import {
	type DayPlan,
	type DayRecord,
	dayPlanOf,
	type PlanItem,
} from "./dailyPlan";

export const planPath = (query = "") =>
	`/api/daily-plan${query ? `?${query}` : ""}`;

export async function fetchDayPlan(date: string | null): Promise<DayPlan> {
	const res = await apiFetch(
		planPath(`view=day${date ? `&date=${date}` : ""}`),
	);
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return dayPlanOf(await res.json());
}

export async function postPlan(
	body: Record<string, unknown>,
): Promise<{ day: DayRecord; projects?: PlanItem[] }> {
	const res = await apiFetch(planPath(), {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return res.json();
}
