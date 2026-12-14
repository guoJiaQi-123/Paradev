/**
 * What the day plan learns from the host's plan-activity record (see
 * host-service `plan-activity`): which goals moved today, the review draft,
 * and which goals have sat on the plan for days.
 */
export interface SessionActivity {
	agent: string | null;
	title: string | null;
	turns: number;
	lastAt: number;
	running: boolean;
}

export type DayActivity = Record<
	string,
	{ name: string; sessions: Record<string, SessionActivity> }
>;

export interface SessionLine {
	workspace: string;
	title: string;
	turns: number;
	running: boolean;
}

export interface ActivityGoal {
	id: string;
	title: string;
	status: string;
	workspaceId?: string | null;
	workspaces?: { id: string }[];
}

export interface PlanDayActivity {
	/** Goal id → what its workspaces ran today, newest first. */
	goals: Record<string, SessionLine[]>;
	/** Workspaces that ran today without a goal. */
	unplanned: { workspaceId: string; name: string; sessions: SessionLine[] }[];
}

/** A goal that has been on this many daily plans is a project, not a step for today. */
export const LONG_RUNNING_DAYS = 3;
const SHOWN_TITLES = 3;

const AGENT_NAMES: Record<string, string> = {
	claude: "Claude",
	codex: "Codex",
	pi: "Pi",
};

const isOpen = (goal: { status: string }) =>
	goal.status === "todo" || goal.status === "in_progress";

const normalized = (title: string) => title.trim().toLowerCase();

function workspaceIds(goal: ActivityGoal): string[] {
	const ids = (goal.workspaces ?? []).map((workspace) => workspace.id);
	if (goal.workspaceId && !ids.includes(goal.workspaceId))
		ids.push(goal.workspaceId);
	return ids;
}

function sessionLines(day: DayActivity, ids: string[]): SessionLine[] {
	return ids
		.flatMap((id) => {
			const workspace = day[id];
			if (!workspace) return [];
			return Object.values(workspace.sessions).map((session) => ({
				session,
				line: {
					workspace: workspace.name,
					title:
						session.title ??
						`${AGENT_NAMES[session.agent ?? ""] ?? session.agent ?? "Agent"} 会话`,
					turns: session.turns,
					running: session.running,
				},
			}));
		})
		.sort((a, b) => b.session.lastAt - a.session.lastAt)
		.map(({ line }) => line);
}

export function planDayActivity(
	goals: ActivityGoal[],
	day: DayActivity,
): PlanDayActivity {
	const linked = new Set(goals.flatMap(workspaceIds));
	const byGoal: Record<string, SessionLine[]> = {};
	for (const goal of goals) {
		const lines = sessionLines(day, workspaceIds(goal));
		if (lines.length > 0) byGoal[goal.id] = lines;
	}
	return {
		goals: byGoal,
		unplanned: Object.keys(day)
			.filter((id) => !linked.has(id))
			.map((id) => ({
				workspaceId: id,
				name: day[id]?.name ?? "",
				sessions: sessionLines(day, [id]),
			})),
	};
}

const titles = (lines: SessionLine[]) =>
	[...new Set(lines.map((line) => line.title))]
		.slice(0, SHOWN_TITLES)
		.join("、");

/** 「做了什么」 bullets for the day, from the plan and what ran. */
export function reviewDraft(
	dayGoals: ActivityGoal[],
	projects: ActivityGoal[],
	activity: PlanDayActivity,
): string[] {
	const lines: string[] = [];
	const done = dayGoals.filter((goal) => goal.status === "done");
	if (done.length > 0)
		lines.push(`- 完成：${done.map((goal) => goal.title).join("、")}`);
	const seen = new Set(done.map((goal) => normalized(goal.title)));
	for (const goal of [...dayGoals, ...projects]) {
		const ran = activity.goals[goal.id];
		if (!ran || seen.has(normalized(goal.title))) continue;
		seen.add(normalized(goal.title));
		lines.push(`- 推进：${goal.title}（${titles(ran)}）`);
	}
	for (const workspace of activity.unplanned)
		lines.push(`- 计划外：${workspace.name}（${titles(workspace.sessions)}）`);
	const untouched = dayGoals.filter(
		(goal) => isOpen(goal) && !activity.goals[goal.id],
	);
	if (untouched.length > 0)
		lines.push(`- 没动：${untouched.map((goal) => goal.title).join("、")}`);
	return lines;
}

/** On how many plans in a row, newest first, the goal stood open. */
export function daysOnPlan(
	title: string,
	days: { items: { title: string; status: string }[] }[],
): number {
	let count = 0;
	for (const day of days) {
		const found = day.items.some(
			(item) => isOpen(item) && normalized(item.title) === normalized(title),
		);
		if (!found) break;
		count += 1;
	}
	return count;
}
