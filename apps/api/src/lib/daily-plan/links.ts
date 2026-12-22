export interface WorkspaceLink {
	id: string;
	name: string;
}

export interface LinkedGoal {
	title: string;
	status: string;
	recurringId?: string | null;
	workspaces?: WorkspaceLink[];
	workspaceId?: string | null;
	workspaceName?: string | null;
}

export type LinkChange = <T extends LinkedGoal>(goal: T) => T;

function links(goal: LinkedGoal): WorkspaceLink[] {
	const list = [...(goal.workspaces ?? [])];
	if (goal.workspaceId && !list.some(({ id }) => id === goal.workspaceId))
		list.push({
			id: goal.workspaceId,
			name: goal.workspaceName || "已关联工作区",
		});
	return list;
}

const withLinks = <T extends LinkedGoal>(
	goal: T,
	workspaces: WorkspaceLink[],
): T => ({
	...goal,
	workspaces,
	workspaceId: workspaces[0]?.id ?? null,
	workspaceName: workspaces[0]?.name ?? null,
});

export const linkWorkspace =
	(workspace: WorkspaceLink): LinkChange =>
	(goal) => {
		const list = links(goal);
		return list.some(({ id }) => id === workspace.id)
			? goal
			: withLinks(goal, [...list, workspace]);
	};

export const unlinkWorkspace =
	(workspaceId: string): LinkChange =>
	(goal) => {
		const list = links(goal);
		return list.some(({ id }) => id === workspaceId)
			? withLinks(
					goal,
					list.filter(({ id }) => id !== workspaceId),
				)
			: goal;
	};

/** The week and each day hold their own copy of a goal; its title or its repeat rule ties them. */
export function isSameGoal(a: LinkedGoal, b: LinkedGoal): boolean {
	if (a.status === "dropped" || b.status === "dropped") return false;
	return (
		(!!a.recurringId && a.recurringId === b.recurringId) ||
		a.title.trim().toLowerCase() === b.title.trim().toLowerCase()
	);
}
