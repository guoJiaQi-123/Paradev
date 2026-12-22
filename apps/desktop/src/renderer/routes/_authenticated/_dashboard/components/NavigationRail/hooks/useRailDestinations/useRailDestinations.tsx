import { useLingui } from "@lingui/react/macro";
import { FEATURE_FLAGS } from "@superset/shared/constants";
import { useFeatureFlagEnabled } from "posthog-js/react";
import type { ComponentType } from "react";
import { PiChatsCircle, PiClockClockwise } from "react-icons/pi";
import {
	TbBook2,
	TbChecklist,
	TbFeather,
	TbGauge,
	TbGitPullRequest,
	TbHistory,
	TbMessages,
	TbNote,
	TbStack2,
} from "react-icons/tb";
import { VscExtensions } from "react-icons/vsc";
import {
	isLive,
	useRoomsStore,
} from "renderer/components/DiscussionRoom/roomEngine";
import { env } from "renderer/env.renderer";
import { useUnreadChatCount } from "renderer/routes/_authenticated/_dashboard/chats/hooks/useUnreadChatCount";
import type { useDashboardNavigation } from "renderer/routes/_authenticated/_dashboard/hooks/useDashboardNavigation";
import { useFailedAutomations } from "renderer/routes/_authenticated/_dashboard/hooks/useFailedAutomations";
import { SolarCheckCircleIcon } from "../../components/SolarCheckCircleIcon";
import {
	isRailDestinationPinned,
	type RailDestinationId,
	resolveRailOrder,
	useRailPinsStore,
} from "../../stores/railPinsStore";

export interface RailDestination {
	id: RailDestinationId;
	label: string;
	alertLabel?: string;
	/** Something is under way there; shown as a working glyph. */
	busyLabel?: string;
	alertClassName?: string;
	icon: ComponentType<{ className?: string; strokeWidth?: number }>;
	isIconFilled?: boolean;
	isActive: boolean;
	isPinned: boolean;
	onClick: () => void;
}

export function useRailDestinations(
	navigation: ReturnType<typeof useDashboardNavigation>,
): RailDestination[] {
	const { t } = useLingui();
	const pinOverrides = useRailPinsStore((state) => state.pinOverrides);
	const railOrder = resolveRailOrder(useRailPinsStore((state) => state.order));
	const isChannelsEnabled =
		useFeatureFlagEnabled(FEATURE_FLAGS.CHANNELS) === true;
	// `?? false`: the hook returns undefined until PostHog flags resolve.
	// Dev builds bypass the flag — the local dev account isn't in the
	// @superset.sh release condition.
	const isPluginsEnabled =
		(useFeatureFlagEnabled(FEATURE_FLAGS.PLUGINS) ?? false) ||
		env.NODE_ENV === "development";
	const { myFailedCount } = useFailedAutomations();
	const discussing = useRoomsStore(
		(s) => Object.values(s.rooms).filter(isLive).length,
	);
	const unreadChats = useUnreadChatCount();

	const destinations: (Omit<RailDestination, "isPinned"> & {
		isAvailable?: boolean;
	})[] = [
		{
			id: "workspaces",
			label: t({ message: "Workspaces" }),
			icon: TbStack2,
			isActive: navigation.isWorkspacesOpen,
			onClick: navigation.openWorkspaces,
		},
		{
			id: "plan",
			label: "计划与复盘",
			icon: TbChecklist,
			isActive: navigation.isPlanOpen,
			onClick: navigation.openPlan,
		},
		{
			id: "projectDocs",
			label: "项目文档台",
			icon: TbBook2,
			isActive: navigation.isProjectDocsOpen,
			onClick: navigation.openProjectDocs,
		},
		{
			id: "discussion",
			label: "讨论室",
			busyLabel:
				discussing > 0 ? `讨论室（${discussing} 个讨论进行中）` : undefined,
			icon: TbMessages,
			isActive: navigation.isDiscussionOpen,
			onClick: navigation.openDiscussion,
		},

		{
			id: "chat",
			label: t({ message: "Chat" }),
			alertLabel:
				unreadChats > 0
					? t({ message: `Chat (${unreadChats} unread)` })
					: undefined,
			alertClassName: "bg-highlight",
			icon: PiChatsCircle,
			isIconFilled: true,
			isActive: navigation.isChannelsOpen,
			onClick: navigation.openChannels,
			isAvailable: isChannelsEnabled,
		},
		{
			id: "pages",
			label: t({ message: "Pages" }),
			icon: TbNote,
			isActive: navigation.isPagesOpen,
			onClick: navigation.openPages,
		},
		{
			id: "plugins",
			label: t({ message: "Plugins" }),
			icon: VscExtensions,
			isIconFilled: true,
			isActive: navigation.isPluginsOpen,
			onClick: navigation.openPlugins,
			isAvailable: isPluginsEnabled,
		},
		{
			id: "quota",
			label: "资源额度",
			icon: TbGauge,
			isActive: navigation.isQuotaOpen,
			onClick: navigation.openQuota,
		},
		{
			id: "magpie",
			label: "Magpie",
			icon: TbFeather,
			isActive: navigation.isMagpieOpen,
			onClick: navigation.openMagpie,
		},
		{
			id: "history",
			label: "History Viewer",
			icon: TbHistory,
			isActive: navigation.isHistoryOpen,
			onClick: navigation.openHistory,
		},
		{
			id: "automations",
			label: t({ message: "Automations" }),
			alertLabel:
				myFailedCount > 0
					? t({ message: `Automations (${myFailedCount} failing)` })
					: undefined,
			icon: PiClockClockwise,
			isIconFilled: true,
			isActive: navigation.isAutomationsOpen,
			onClick:
				myFailedCount > 0
					? navigation.openFailedAutomations
					: navigation.openAutomations,
		},
		{
			id: "tasks",
			label: t({ message: "Tasks" }),
			icon: SolarCheckCircleIcon,
			isActive: navigation.isTasksOpen,
			onClick: navigation.openTasks,
		},
		{
			id: "pullRequests",
			label: t({ message: "Pull requests" }),
			icon: TbGitPullRequest,
			isActive: navigation.isPullRequestsOpen,
			onClick: navigation.openPullRequests,
		},
	];

	return destinations
		.filter(({ isAvailable = true }) => isAvailable)
		.sort((a, b) => railOrder.indexOf(a.id) - railOrder.indexOf(b.id))
		.map(({ isAvailable: _isAvailable, ...destination }) => ({
			...destination,
			isPinned: isRailDestinationPinned(pinOverrides, destination.id),
		}));
}
