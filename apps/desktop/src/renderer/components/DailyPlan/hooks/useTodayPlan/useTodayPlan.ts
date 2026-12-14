import { useQuery, useQueryClient } from "@tanstack/react-query";
import { env } from "renderer/env.renderer";
import {
	type DayPlanInsights,
	type DayPlanRecord,
	EMPTY_INSIGHTS,
	type PlanItem,
	todayBeijing,
} from "../../types";

export type TodayPlan = DayPlanInsights & {
	day: DayPlanRecord;
	carryOver: { fromDate: string | null; items: PlanItem[] };
};

const TODAY_PLAN_KEY = ["daily-plan", "today"] as const;

function planUrl(query = ""): string {
	return `${env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "")}/api/daily-plan${query}`;
}

/** Today's plan with what ran on it; `act` posts a plan action for today and reloads it. */
export function useTodayPlan({ enabled = true }: { enabled?: boolean } = {}) {
	const queryClient = useQueryClient();
	const date = todayBeijing();
	const query = useQuery({
		queryKey: [...TODAY_PLAN_KEY, date],
		queryFn: async (): Promise<TodayPlan> => {
			const res = await fetch(planUrl(`?view=day&date=${date}`));
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return {
				...EMPTY_INSIGHTS,
				carryOver: { fromDate: null, items: [] },
				...((await res.json()) as Partial<TodayPlan> & { day: DayPlanRecord }),
			};
		},
		enabled,
		staleTime: 60_000,
		refetchInterval: 5 * 60_000,
	});
	const act = async (body: Record<string, unknown>) => {
		const res = await fetch(planUrl(), {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ ...body, date }),
		});
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		await queryClient.invalidateQueries({ queryKey: TODAY_PLAN_KEY });
	};
	return { date, plan: query.data, isError: query.isError, act };
}
