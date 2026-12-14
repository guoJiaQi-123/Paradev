import { getItemWorkspaces, type PlanItem } from "../../types";

export interface GoalWorkspace {
	id: string;
	projectId: string | null;
	tags?: string[];
}

export interface LinkedGoal {
	item: PlanItem;
	scope: "today" | "week";
}

const titleKey = (item: PlanItem) => item.title.trim().toLowerCase();
const isLive = (item: PlanItem) => item.status !== "dropped";

function isLinked(item: PlanItem, workspace: GoalWorkspace): boolean {
	if (getItemWorkspaces(item).some((link) => link.id === workspace.id)) {
		return true;
	}
	return (item.groups ?? []).some(
		(group) =>
			Boolean(group.tag) &&
			(workspace.tags ?? []).includes(group.tag ?? "") &&
			(!group.projectId || group.projectId === workspace.projectId),
	);
}

/** The goals a workspace works toward: today's first, then the week's that are not on today. */
export function linkedGoals(
	today: PlanItem[],
	week: PlanItem[],
	workspace: GoalWorkspace,
): LinkedGoal[] {
	const onToday = new Set(today.filter(isLive).map(titleKey));
	return [
		...today
			.filter((item) => isLive(item) && isLinked(item, workspace))
			.map((item) => ({ item, scope: "today" as const })),
		...week
			.filter(
				(item) =>
					isLive(item) &&
					!onToday.has(titleKey(item)) &&
					isLinked(item, workspace),
			)
			.map((item) => ({ item, scope: "week" as const })),
	];
}
