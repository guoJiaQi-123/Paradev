export interface DashboardSidebarSectionActionsProps {
	color: string | null;
	onRename: () => void;
	onSetColor?: (color: string | null) => void;
	onDelete: () => void;
	/** Tag-backed folders only: hide the folder without untagging anyone. */
	onHide?: () => void;
	/** Tag-backed folders only: create a session/workspace filed into it. */
	onNew?: { label: string; run: () => void };
	/** Open every member as a session tab. Absent for an empty folder. */
	onOpenTabs?: () => void;
	/** Show the members side by side. Absent for fewer than two. */
	onOpenSplit?: () => void;
}

export type SectionActionsMenuKind = "context" | "dropdown";
