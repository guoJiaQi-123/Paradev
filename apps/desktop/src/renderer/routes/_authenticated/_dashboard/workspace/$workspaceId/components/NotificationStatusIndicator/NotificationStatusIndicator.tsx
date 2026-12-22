import type { Tab } from "@superset/panes";
import { WaveSpinner } from "@superset/ui/atoms/WaveSpinner";
import { cn } from "@superset/ui/utils";
import { StatusIndicator } from "renderer/screens/main/components/StatusIndicator";
import {
	getNotificationSourcesForTab,
	type NotificationSourceInput,
} from "renderer/stores/notifications";
import { useTabStatus } from "../../providers/WorkspaceTabStatusProvider";

interface NotificationStatusIndicatorProps {
	sources: Iterable<NotificationSourceInput>;
	className?: string;
}

export function NotificationStatusIndicator({
	sources,
	className,
}: NotificationStatusIndicatorProps) {
	const status = useTabStatus(sources);
	if (!status) return null;
	if (status === "working") {
		// Same color as the working glyph by the workspace in the sidebar.
		return (
			<WaveSpinner size="compact" className={cn("text-highlight", className)} />
		);
	}
	return <StatusIndicator status={status} className={className} />;
}

export function renderTabStatus(tab: Tab<unknown>) {
	return (
		<NotificationStatusIndicator sources={getNotificationSourcesForTab(tab)} />
	);
}
