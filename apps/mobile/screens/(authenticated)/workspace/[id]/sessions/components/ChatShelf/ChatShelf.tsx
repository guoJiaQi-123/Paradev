import { ChevronDown, ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/useTheme";
import type { ShelfChat, ShelfGroups } from "../../utils/shelfChats";
import { ShelfRow } from "./components/ShelfRow";

/** The workspace's chats without a tab: pinned, closed, then archived folded away. */
export function ChatShelf({
	groups,
	onOpen,
	onActions,
}: {
	groups: ShelfGroups;
	onOpen: (chat: ShelfChat) => void;
	onActions: (chat: ShelfChat) => void;
}) {
	const theme = useTheme();
	const [showArchived, setShowArchived] = useState(false);
	const sections = [
		{ label: "置顶", chats: groups.pinned },
		{ label: "已关闭", chats: groups.closed },
	].filter((section) => section.chats.length > 0);
	return (
		<View className="pt-3">
			{sections.map((section) => (
				<View key={section.label}>
					<Text className="px-3 pt-2 pb-1 text-muted-foreground text-xs">
						{section.label}
					</Text>
					{section.chats.map((chat) => (
						<ShelfRow
							key={chat.key}
							chat={chat}
							onOpen={onOpen}
							onActions={onActions}
						/>
					))}
				</View>
			))}
			{groups.archived.length > 0 && (
				<View>
					<Pressable
						onPress={() => setShowArchived((value) => !value)}
						className="flex-row items-center gap-1 px-3 pt-2 pb-1 active:opacity-60"
					>
						{showArchived ? (
							<ChevronDown size={13} color={theme.mutedForeground} />
						) : (
							<ChevronRight size={13} color={theme.mutedForeground} />
						)}
						<Text className="text-muted-foreground text-xs">
							已归档 {groups.archived.length}
						</Text>
					</Pressable>
					{showArchived &&
						groups.archived.map((chat) => (
							<ShelfRow
								key={chat.key}
								chat={chat}
								onOpen={onOpen}
								onActions={onActions}
							/>
						))}
				</View>
			)}
			{groups.hiddenEmpty > 0 && (
				<Text className="px-3 pt-2 text-muted-foreground/70 text-xs">
					已隐藏 {groups.hiddenEmpty} 个没发过消息的空聊天
				</Text>
			)}
		</View>
	);
}
