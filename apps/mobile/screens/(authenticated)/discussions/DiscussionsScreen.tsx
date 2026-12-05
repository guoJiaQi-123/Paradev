import { topicTitle } from "@superset/host-service/discussion-rooms";
import { useRouter } from "expo-router";
import { useMemo } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { StatusPill } from "./components/StatusPill";
import {
	type RoomListEntry,
	useHostRooms,
	useRoomHosts,
} from "./hooks/useDiscussionRooms";
import { relativeTime } from "./utils";

/** Every discussion room on the organization's online hosts, latest first. */
export function DiscussionsScreen() {
	const router = useRouter();
	const { hosts, loading } = useRoomHosts();
	const { results, errors } = useHostRooms(hosts, null);
	const rooms = useMemo(
		() =>
			hosts
				.flatMap((host) =>
					(results[host.hostId]?.rooms ?? []).map((room) => ({
						room,
						host,
						speaking: results[host.hostId]?.live[room.id]?.speaking.length ?? 0,
					})),
				)
				.sort((a, b) => b.room.lastActivityAt - a.room.lastActivityAt),
		[hosts, results],
	);
	const answered = hosts.filter(
		(h) => results[h.hostId] || errors[h.hostId],
	).length;

	if (loading || (hosts.length > 0 && answered === 0)) {
		return (
			<View className="bg-background flex-1 items-center justify-center">
				<Spinner className="size-5" />
			</View>
		);
	}

	return (
		<ScrollView
			className="bg-background flex-1"
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 48 }}
		>
			{hosts.length > 0 ? (
				<Pressable
					onPress={() => router.push("/(authenticated)/discussions/new")}
					className="border-border active:bg-accent items-center rounded-xl border border-dashed py-3"
				>
					<Text className="text-primary font-medium">＋ 新建讨论</Text>
				</Pressable>
			) : null}
			{hosts.length === 0 ? (
				<Text className="text-muted-foreground py-10 text-center">
					没有在线的主机。讨论室跑在工作区所在的主机上，主机上线后这里就能看到。
				</Text>
			) : rooms.length === 0 ? (
				<Text className="text-muted-foreground py-10 text-center">
					还没有讨论。在电脑上的讨论室新建一个，这里就能跟进和主持。
				</Text>
			) : (
				rooms.map(({ room, host, speaking }) => (
					<RoomRow
						key={room.id}
						room={room}
						speaking={speaking}
						onPress={() =>
							router.push({
								pathname: "/(authenticated)/discussions/[host]/[id]",
								params: { host: host.hostId, id: room.id },
							})
						}
					/>
				))
			)}
			{Object.keys(errors).length > 0 && (
				<Text className="text-muted-foreground text-center text-xs">
					有 {Object.keys(errors).length} 台主机暂时连不上，正在重试…
				</Text>
			)}
		</ScrollView>
	);
}

function RoomRow({
	room,
	speaking,
	onPress,
}: {
	room: RoomListEntry;
	speaking: number;
	onPress: () => void;
}) {
	return (
		<Pressable
			onPress={onPress}
			className="bg-card active:bg-accent rounded-xl border border-border px-4 py-3"
		>
			<View className="flex-row items-center gap-2">
				<Text className="flex-1 font-medium" numberOfLines={1}>
					{topicTitle(room.topic)}
				</Text>
				{room.asking && (
					<Text className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-600">
						在问你
					</Text>
				)}
				<StatusPill status={room.status} />
			</View>
			<Text className="text-muted-foreground mt-1 text-sm" numberOfLines={2}>
				{room.preview || "还没有发言"}
			</Text>
			<View className="mt-2 flex-row items-center gap-2">
				<Text
					className="text-muted-foreground flex-1 text-xs"
					numberOfLines={1}
				>
					{room.members
						.filter((m) => !m.removed)
						.map((m) => m.nickname)
						.join("、")}
					{room.round > 0 ? ` · 第 ${room.round} 轮` : ""}
					{speaking > 0 ? ` · ${speaking} 人在发言` : ""}
				</Text>
				<Text className="text-muted-foreground text-xs">
					{relativeTime(room.lastActivityAt)}
				</Text>
			</View>
		</Pressable>
	);
}
