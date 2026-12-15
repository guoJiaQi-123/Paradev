import { presetForAcpHarness } from "@superset/chat/core";
import { formatCompactRelativeTime } from "@superset/i18n/format";
import { AGENT_IDENTITY_LABELS } from "@superset/shared/agent-catalog";
import { cn } from "@superset/ui/utils";
import {
	Archive,
	ArchiveRestore,
	Copy,
	MessageSquare,
	Pin,
	PinOff,
} from "lucide-react";
import type { ReactNode } from "react";
import { usePresetIcon } from "renderer/assets/app-icons/preset-icons";
import { type ChatEntry, chatDisplayTitle } from "../../utils/groupChats";

export function ChatsMenuRow({
	entry,
	isOpen,
	onOpen,
	onTogglePin,
	onToggleArchive,
	onCopyId,
}: {
	entry: ChatEntry;
	isOpen: boolean;
	onOpen: () => void;
	onTogglePin: () => void;
	onToggleArchive: () => void;
	onCopyId: () => void;
}) {
	const presetId = presetForAcpHarness(entry.harness) ?? "";
	const iconSrc = usePresetIcon(presetId);
	const agentLabel =
		AGENT_IDENTITY_LABELS[presetId as keyof typeof AGENT_IDENTITY_LABELS] ??
		presetId;
	const title = chatDisplayTitle(entry);
	const archived = entry.archivedAt !== null;
	const actions: { label: string; icon: ReactNode; run: () => void }[] = [
		...(archived
			? []
			: [
					{
						label: entry.pinnedAt === null ? "置顶" : "取消置顶",
						icon: entry.pinnedAt === null ? <Pin /> : <PinOff />,
						run: onTogglePin,
					},
				]),
		{
			label: archived ? "恢复" : "归档",
			icon: archived ? <ArchiveRestore /> : <Archive />,
			run: onToggleArchive,
		},
		{ label: "复制会话编号", icon: <Copy />, run: onCopyId },
	];
	return (
		<div className="group flex items-center gap-1 rounded-md px-2 py-1.5 text-xs hover:bg-fill-hover">
			<button
				type="button"
				onClick={onOpen}
				className="flex min-w-0 flex-1 items-center gap-2 text-left"
			>
				{iconSrc ? (
					<img
						src={iconSrc}
						alt={agentLabel}
						title={agentLabel}
						className="size-3.5 shrink-0"
						draggable={false}
					/>
				) : (
					<MessageSquare className="size-3.5 shrink-0" />
				)}
				<span
					className={cn(
						"min-w-0 flex-1 truncate",
						!entry.title && "text-muted-foreground",
					)}
				>
					{title ?? "空聊天"}
				</span>
				{isOpen && (
					<span
						className="size-1.5 shrink-0 rounded-full bg-emerald-500"
						title="已打开"
					/>
				)}
				<span className="shrink-0 text-muted-foreground group-hover:hidden">
					{formatCompactRelativeTime(entry.updatedAt)}
				</span>
			</button>
			<div className="hidden shrink-0 items-center group-hover:flex">
				{actions.map((action) => (
					<button
						key={action.label}
						type="button"
						title={action.label}
						aria-label={action.label}
						onClick={action.run}
						className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-fill-hover hover:text-foreground [&_svg]:size-3.5"
					>
						{action.icon}
					</button>
				))}
			</div>
		</div>
	);
}
