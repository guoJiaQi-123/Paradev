import { presetForAcpHarness } from "@superset/chat/core";
import { formatCompactRelativeTime } from "@superset/i18n/format";
import { MoreHorizontal } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/useTheme";
import { cn } from "@/lib/utils";
import { AgentMark } from "@/screens/(authenticated)/(home)/new-session/agent";
import type { ShelfChat } from "../../../../utils/shelfChats";

export function ShelfRow({
	chat,
	onOpen,
	onActions,
}: {
	chat: ShelfChat;
	onOpen: (chat: ShelfChat) => void;
	onActions: (chat: ShelfChat) => void;
}) {
	const theme = useTheme();
	const title = chat.title || chat.preview || "空聊天";
	return (
		<View className="h-12 flex-row items-center rounded-xl pr-1">
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={title}
				onPress={() => onOpen(chat)}
				onLongPress={() => onActions(chat)}
				className="h-full flex-1 flex-row items-center gap-2.5 pl-3 pr-2 active:opacity-60"
			>
				<AgentMark
					agentId={presetForAcpHarness(chat.harness) ?? ""}
					size={16}
					color={theme.mutedForeground}
				/>
				<Text
					className={cn(
						"flex-1 text-[15px]",
						!chat.title && "text-muted-foreground",
					)}
					numberOfLines={1}
				>
					{title}
				</Text>
				<Text className="text-muted-foreground text-xs">
					{formatCompactRelativeTime(chat.updatedAt)}
				</Text>
			</Pressable>
			<Pressable
				accessibilityLabel="更多操作"
				onPress={() => onActions(chat)}
				hitSlop={8}
				className="size-9 items-center justify-center active:opacity-60"
			>
				<MoreHorizontal
					size={17}
					color={theme.mutedForeground}
					strokeWidth={2}
				/>
			</Pressable>
		</View>
	);
}
