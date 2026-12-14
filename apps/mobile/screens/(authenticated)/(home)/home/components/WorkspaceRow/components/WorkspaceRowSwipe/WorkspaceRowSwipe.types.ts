import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";

export interface SwipeAction {
	label: string;
	icon: LucideIcon;
	color: string;
	onPress: () => void;
}

export interface WorkspaceRowSwipeProps {
	enabled: boolean;
	/** Swiping the row right far enough runs this. */
	fullSwipe: SwipeAction;
	/** Swiping the row left shows these. */
	buttons: SwipeAction[];
	children: ReactNode;
}

export type WorkspaceRowSwipeComponent = (
	props: WorkspaceRowSwipeProps,
) => ReactNode;
