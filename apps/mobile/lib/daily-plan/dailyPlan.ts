/** The shapes the devbox API's /api/daily-plan reads and writes (apps/api). */
export type PlanStatus = "todo" | "in_progress" | "done" | "dropped";

export interface PlanItem {
	id: string;
	priority: "P0" | "P1" | "P2";
	title: string;
	notes?: string;
	status: PlanStatus;
	subtasks?: { id: string; title: string; done: boolean }[];
	workspaces?: { id: string; name: string }[];
	workspaceName?: string | null;
}

export interface DayRecord {
	date: string;
	items: PlanItem[];
	reviewNote: string;
	[key: string]: unknown;
}

export interface SessionLine {
	workspace: string;
	title: string;
	turns: number;
	running: boolean;
}

export interface DayPlan {
	day: DayRecord;
	today: string;
	/** The week's goals: projects that run for days. */
	projects: PlanItem[];
	activity: {
		goals: Record<string, SessionLine[]>;
		unplanned: { workspaceId: string; name: string; sessions: SessionLine[] }[];
	};
	reviewDraft: string[];
	/** Today's goals that have stood on the plan for days. */
	longRunning: string[];
	carryOver: { fromDate: string | null; items: PlanItem[] };
}

/** An API from before the week goals and activity reads as having none. */
export function dayPlanOf(
	body: Partial<DayPlan> & { day: DayRecord },
): DayPlan {
	return {
		day: body.day,
		today: body.today ?? body.day.date,
		projects: body.projects ?? [],
		activity: body.activity ?? { goals: {}, unplanned: [] },
		reviewDraft: body.reviewDraft ?? [],
		longRunning: body.longRunning ?? [],
		carryOver: body.carryOver ?? { fromDate: null, items: [] },
	};
}

export const isOpenGoal = (item: PlanItem) =>
	item.status === "todo" || item.status === "in_progress";

/** How many of the plan's goals, today's or the week's, ran today. */
export function movedToday(plan: DayPlan): number {
	const titles = new Set(
		[...plan.day.items, ...plan.projects]
			.filter((item) => plan.activity.goals[item.id])
			.map((item) => item.title.trim().toLowerCase()),
	);
	return titles.size;
}
