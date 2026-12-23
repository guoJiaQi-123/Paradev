import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "renderer/lib/apiFetch";
import {
	type DayPlanInsights,
	type DayPlanRecord,
	EMPTY_INSIGHTS,
	type PlanItem,
} from "../../types";
import { useToday } from "../useToday";

export type TodayPlan = DayPlanInsights & {
	day: DayPlanRecord;
	carryOver: { fromDate: string | null; items: PlanItem[] };
};

const TODAY_PLAN_KEY = ["daily-plan", "today"] as const;

const PATH = "/api/daily-plan";

const REFRESH_MS = 5 * 60_000;
const LIVE_REFRESH_MS = 15_000;

/** Today's plan, or `day`'s, with what ran on it; `act` posts a plan action for that day and reloads it. */
export function useTodayPlan({
	enabled = true,
	live = false,
	day,
}: {
	enabled?: boolean;
	live?: boolean;
	day?: string;
} = {}) {
	const queryClient = useQueryClient();
	const today = useToday();
	const date = day ?? today;
	const query = useQuery({
		queryKey: [...TODAY_PLAN_KEY, date],
		queryFn: async (): Promise<TodayPlan> => {
			const res = await apiFetch(`${PATH}?view=day&date=${date}`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return {
				...EMPTY_INSIGHTS,
				carryOver: { fromDate: null, items: [] },
				...((await res.json()) as Partial<TodayPlan> & { day: DayPlanRecord }),
			};
		},
		enabled,
		staleTime: 60_000,
		refetchInterval: live ? LIVE_REFRESH_MS : REFRESH_MS,
	});
	const act = async (body: Record<string, unknown>) => {
		const res = await apiFetch(PATH, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ ...body, date }),
		});
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		await queryClient.invalidateQueries({ queryKey: TODAY_PLAN_KEY });
	};
	return {
		date,
		plan: query.data,
		isError: query.isError,
		refetch: query.refetch,
		act,
	};
}
