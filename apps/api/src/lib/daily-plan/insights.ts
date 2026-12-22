/**
 * What the day plan learns from the host's plan-activity record (see
 * host-service `plan-activity`): which goals moved today, the review draft,
 * and which goals have sat on the plan for days.
 */
export interface SessionActivity {
	agent: string | null;
	title: string | null;
	chatSessionId?: string;
	turns: number;
	lastAt: number;
	running: boolean;
}

export type DayActivity = Record<
	string,
	{
		name: string;
		projectId?: string | null;
		tags?: string[];
		sessions: Record<string, SessionActivity>;
	}
>;

export interface SessionLine {
	workspaceId: string;
	workspace: string;
	/** Set for a chat; an agent in a terminal has only `terminalId`. */
	chatSessionId: string | null;
	terminalId: string;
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
	groups?: { tag?: string | null; projectId?: string | null }[];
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
const TITLE_LENGTH = 40;

const AGENT_NAMES: Record<string, string> = {
	claude: "Claude",
	codex: "Codex",
	pi: "Pi",
	agy: "Antigravity",
};

const isOpen = (goal: { status: string }) =>
	goal.status === "todo" || goal.status === "in_progress";

const normalized = (title: string) => title.trim().toLowerCase();

/** The goal's workspaces, and those in its sidebar groups that ran on the day. */
function workspaceIds(goal: ActivityGoal, day: DayActivity): string[] {
	const ids = new Set((goal.workspaces ?? []).map((workspace) => workspace.id));
	if (goal.workspaceId) ids.add(goal.workspaceId);
	for (const { tag, projectId } of goal.groups ?? []) {
		if (!tag) continue;
		for (const [id, workspace] of Object.entries(day)) {
			if (projectId && workspace.projectId !== projectId) continue;
			if (workspace.tags?.includes(tag)) ids.add(id);
		}
	}
	return [...ids];
}

/** A chat launched from a goal opens with the goal's text, so that title says nothing new. */
function sessionTitle(session: SessionActivity, goalTitle?: string): string {
	const title = (session.title ?? "")
		.replace(/\s+/g, " ")
		.replace(/^\[P\d\] /, "")
		.trim();
	const repeatsGoal =
		goalTitle && normalized(title).startsWith(normalized(goalTitle));
	if (!title || repeatsGoal)
		return `${AGENT_NAMES[session.agent ?? ""] ?? session.agent ?? "Agent"} 会话`;
	const characters = [...title];
	return characters.length > TITLE_LENGTH
		? `${characters.slice(0, TITLE_LENGTH).join("")}…`
		: title;
}

function sessionLines(
	day: DayActivity,
	ids: string[],
	goalTitle?: string,
): SessionLine[] {
	return ids
		.flatMap((id) => {
			const workspace = day[id];
			if (!workspace) return [];
			return Object.entries(workspace.sessions).map(
				([terminalId, session]) => ({
					session,
					line: {
						workspaceId: id,
						workspace: workspace.name,
						chatSessionId: session.chatSessionId ?? null,
						terminalId,
						title: sessionTitle(session, goalTitle),
						turns: session.turns,
						running: session.running,
					},
				}),
			);
		})
		.sort((a, b) => b.session.lastAt - a.session.lastAt)
		.map(({ line }) => line);
}

export function planDayActivity(
	goals: ActivityGoal[],
	day: DayActivity,
): PlanDayActivity {
	const linked = new Set(goals.flatMap((goal) => workspaceIds(goal, day)));
	const byGoal: Record<string, SessionLine[]> = {};
	for (const goal of goals) {
		const lines = sessionLines(day, workspaceIds(goal, day), goal.title);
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
