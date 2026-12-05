import {
	activeMembers,
	issueStatus,
	MODERATOR,
	type Room,
	type RoomMember,
	type RoomMessage,
	topicTitle,
} from "@superset/host-service/discussion-rooms";
import * as Haptics from "expo-haptics";
import { Stack, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import type { ScrollViewInstance } from "react-native";
import {
	Alert,
	KeyboardAvoidingView,
	Platform,
	Pressable,
	ScrollView,
	TextInput,
	View,
} from "react-native";
import { MessageResponse } from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/useTheme";
import { StatusPill } from "./components/StatusPill";
import {
	type HostTarget,
	type Live,
	roomApi,
	useHostRooms,
	useRoomHosts,
} from "./hooks/useDiscussionRooms";
import { COLORS, PAUSE_HINT } from "./utils";

const messageOf = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

/** One discussion, live: speeches, the issue list, and the moderator's controls. */
export function RoomScreen() {
	const { host: hostId, id } = useLocalSearchParams<{
		host: string;
		id: string;
	}>();
	const { hosts, loading } = useRoomHosts();
	const host = hosts.find((h) => h.hostId === hostId);
	const { results, errors } = useHostRooms(host ? [host] : [], id ?? null);
	const room = host ? (results[host.hostId]?.room as Room | null) : null;
	const live = room ? results[host?.hostId ?? ""]?.live[room.id] : undefined;

	if (!host || !room) {
		const error = host ? errors[host.hostId] : undefined;
		return (
			<View className="bg-background flex-1 items-center justify-center gap-3 p-8">
				<Stack.Screen options={{ title: "讨论" }} />
				{loading || (host && !error) ? (
					<Spinner className="size-5" />
				) : (
					<Text className="text-muted-foreground text-center">
						{host
							? `连不上这台主机：${error}`
							: "这个讨论所在的主机现在不在线。"}
					</Text>
				)}
			</View>
		);
	}
	return <RoomView host={host} room={room} live={live} />;
}

function RoomView({
	host,
	room,
	live,
}: {
	host: HostTarget;
	room: Room;
	live: Live | undefined;
}) {
	const theme = useTheme();
	const api = roomApi(host.url);
	const scrollRef = useRef<ScrollViewInstance>(null);
	const nearBottom = useRef(true);
	const [text, setText] = useState("");
	const [sending, setSending] = useState(false);
	const members = activeMembers(room);
	const byId = new Map(room.members.map((m) => [m.id, m]));
	const speaking = (live?.speaking ?? [])
		.map((mid) => `「${byId.get(mid)?.nickname ?? "?"}」`)
		.join("");
	const busy = room.status === "running" || room.status === "summarizing";
	const researching = room.messages.some(
		(m) => m.kind === "research" && m.status === "streaming",
	);

	const run = (action: () => Promise<unknown>) => {
		void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
		action().catch((error) => Alert.alert("没有成功", messageOf(error)));
	};
	const send = async () => {
		const value = text.trim();
		if (!value || sending) return;
		setSending(true);
		try {
			await api.postMessage.mutate({ id: room.id, text: value });
			setText("");
			nearBottom.current = true;
		} catch (error) {
			Alert.alert("发送失败", messageOf(error));
		} finally {
			setSending(false);
		}
	};
	const askSummary = () =>
		Alert.alert(
			"请谁来总结？",
			"会开一个新会话通读讨论，写出共识、分歧和下一步。",
			[
				...members.map((m) => ({
					text: m.nickname,
					onPress: () =>
						run(() => api.summarize.mutate({ id: room.id, memberId: m.id })),
				})),
				{ text: "取消", style: "cancel" as const },
			],
		);

	return (
		<KeyboardAvoidingView
			className="bg-background flex-1"
			behavior={Platform.OS === "ios" ? "padding" : undefined}
			keyboardVerticalOffset={100}
		>
			<Stack.Screen options={{ title: topicTitle(room.topic) }} />
			<ScrollView
				ref={scrollRef}
				className="flex-1"
				contentInsetAdjustmentBehavior="automatic"
				contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 24 }}
				onScroll={(e) => {
					const { contentOffset, contentSize, layoutMeasurement } =
						e.nativeEvent;
					nearBottom.current =
						contentSize.height - contentOffset.y - layoutMeasurement.height <
						160;
				}}
				scrollEventThrottle={100}
				onContentSizeChange={() => {
					if (nearBottom.current)
						scrollRef.current?.scrollToEnd({ animated: true });
				}}
			>
				<View className="flex-row items-center gap-2">
					<StatusPill status={room.status} />
					<Text className="text-muted-foreground flex-1 text-xs">
						{members.map((m) => m.nickname).join("、")}
						{room.round > 0
							? ` · 第 ${room.round}/${room.roundsTarget} 轮`
							: ""}
						{room.costUsd > 0 ? ` · $${room.costUsd.toFixed(2)}` : ""}
					</Text>
				</View>
				<IssueList room={room} />
				{room.messages.map((m) => (
					<MessageRow
						key={m.id}
						message={m}
						member={m.memberId ? byId.get(m.memberId) : undefined}
						onRetry={
							!busy && m.status === "error" && m.memberId
								? () =>
										run(() =>
											api.retrySpeaker.mutate({
												id: room.id,
												memberId: m.memberId as string,
											}),
										)
								: undefined
						}
					/>
				))}
			</ScrollView>
			<View className="border-border gap-2 border-t px-3 pt-2 pb-6">
				{busy ? (
					<Text className="text-muted-foreground text-xs" numberOfLines={2}>
						{speaking
							? `${speaking}正在${researching ? "调研" : "发言"}…`
							: room.status === "summarizing"
								? "正在写总结…"
								: "准备下一位发言…"}
					</Text>
				) : room.pauseReason && PAUSE_HINT[room.pauseReason] ? (
					<Text className="text-muted-foreground text-xs">
						{PAUSE_HINT[room.pauseReason]}
					</Text>
				) : null}
				<View className="flex-row gap-2">
					{busy ? (
						<Button
							variant="outline"
							size="sm"
							className="flex-1"
							onPress={() => run(() => api.stop.mutate({ id: room.id }))}
						>
							<Text>停止</Text>
						</Button>
					) : (
						<>
							<Button
								size="sm"
								className="flex-1"
								onPress={() =>
									run(() => api.startRounds.mutate({ id: room.id }))
								}
							>
								<Text>{room.round > 0 ? "继续讨论" : "开始讨论"}</Text>
							</Button>
							<Button
								variant="outline"
								size="sm"
								className="flex-1"
								onPress={askSummary}
							>
								<Text>请人总结</Text>
							</Button>
						</>
					)}
				</View>
				<View className="flex-row items-end gap-2">
					<TextInput
						value={text}
						onChangeText={setText}
						placeholder={`以${MODERATOR}身份发言，@昵称 可以点名`}
						placeholderTextColor={theme.mutedForeground}
						multiline
						className="border-border text-foreground max-h-32 flex-1 rounded-xl border px-3 py-2 text-base"
					/>
					<Button
						size="sm"
						disabled={!text.trim() || sending}
						onPress={() => void send()}
					>
						<Text>发送</Text>
					</Button>
				</View>
			</View>
		</KeyboardAvoidingView>
	);
}

function Avatar({
	member,
}: {
	member: Pick<RoomMember, "nickname" | "color">;
}) {
	return (
		<View
			className="size-8 items-center justify-center rounded-full"
			style={{ backgroundColor: COLORS[member.color % COLORS.length] }}
		>
			<Text className="text-xs font-medium text-white">
				{[...member.nickname][0]}
			</Text>
		</View>
	);
}

function MessageRow({
	message,
	member,
	onRetry,
}: {
	message: RoomMessage;
	member?: RoomMember;
	onRetry?: () => void;
}) {
	const streaming = message.status === "streaming";
	if (message.role === "round")
		return (
			<View className="flex-row items-center gap-3">
				<View className="bg-border h-px flex-1" />
				<Text className="text-muted-foreground text-xs">{message.text}</Text>
				<View className="bg-border h-px flex-1" />
			</View>
		);
	if (message.role === "system")
		return (
			<Text className="text-muted-foreground text-center text-xs">
				{message.text}
			</Text>
		);
	if (message.role === "user")
		return (
			<View className="items-end">
				<Text className="text-muted-foreground mb-1 text-xs">
					{MODERATOR}（我）
				</Text>
				<View className="bg-primary/10 max-w-[85%] rounded-2xl px-3 py-2">
					<Text>{message.text}</Text>
				</View>
			</View>
		);
	const who = member ?? { nickname: message.label ?? "?", color: 0 };
	const summary = message.role === "summary";
	return (
		<View
			className={
				summary ? "border-primary/40 bg-primary/5 rounded-xl border p-3" : ""
			}
		>
			<View className="mb-1 flex-row items-center gap-2">
				{summary ? null : <Avatar member={who} />}
				<Text className="font-medium">
					{summary ? `讨论总结 · 由「${message.label}」整理` : who.nickname}
				</Text>
				{member && !summary ? (
					<Text
						className="text-muted-foreground flex-1 text-xs"
						numberOfLines={1}
					>
						{member.modelLabel ?? member.agentLabel}
					</Text>
				) : null}
				{message.kind === "research" ? (
					<Text className="bg-primary/10 text-primary rounded px-1.5 py-0.5 text-[11px]">
						调研简报
					</Text>
				) : null}
				{message.status === "interrupted" ? (
					<Text className="text-[11px] text-amber-600">被打断</Text>
				) : null}
			</View>
			{message.text ? (
				<MessageResponse>{message.text}</MessageResponse>
			) : streaming ? (
				<Text className="text-muted-foreground text-sm">
					{message.activity ??
						(summary
							? "正在通读讨论记录…"
							: message.kind === "research"
								? "调研中…"
								: "思考中…")}
				</Text>
			) : null}
			{message.stances && message.stances.length > 0 ? (
				<View className="mt-1.5 flex-row flex-wrap gap-1">
					{message.stances.map((line, i) => (
						<Text
							// biome-ignore lint/suspicious/noArrayIndexKey: lines never reorder
							key={i}
							className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[11px]"
							numberOfLines={1}
						>
							{line.issue === null
								? `新议题：${line.text}`
								: `#${line.issue} ${line.stance}`}
						</Text>
					))}
				</View>
			) : null}
			{message.error ? (
				<View className="mt-1 flex-row items-center gap-2">
					<Text className="text-destructive flex-1 text-sm">
						⚠️ {message.error}
					</Text>
					{onRetry ? (
						<Button variant="outline" size="sm" onPress={onRetry}>
							<Text>重试</Text>
						</Button>
					) : null}
				</View>
			) : null}
		</View>
	);
}

const STATUS_TEXT = { agreed: "已一致", rejected: "已否决", open: "未一致" };

/** The issue list, folded to one line until tapped. */
function IssueList({ room }: { room: Room }) {
	const [open, setOpen] = useState(false);
	const issues = room.issues ?? [];
	if (issues.length === 0) return null;
	const ids = activeMembers(room).map((m) => m.id);
	const name = (mid: string) =>
		room.members.find((m) => m.id === mid)?.nickname ?? "?";
	const openCount = issues.filter((i) => issueStatus(i, ids) === "open").length;
	return (
		<View className="border-border rounded-xl border">
			<Pressable
				className="flex-row items-center px-3 py-2"
				onPress={() => setOpen((o) => !o)}
			>
				<Text className="flex-1 text-sm font-medium">
					分歧清单 ·{" "}
					{openCount > 0
						? `${openCount} 个未一致 / 共 ${issues.length} 个`
						: `${issues.length} 个都已定下`}
				</Text>
				<Text className="text-muted-foreground text-xs">
					{open ? "收起" : "展开"}
				</Text>
			</Pressable>
			{open ? (
				<View className="border-border gap-3 border-t px-3 py-2">
					{issues.map((issue) => {
						const status = issueStatus(issue, ids);
						return (
							<View key={issue.id} className="gap-1">
								<Text className="text-sm">
									<Text className="text-muted-foreground">#{issue.id} </Text>
									{issue.text}
									<Text
										className={
											status === "open"
												? "text-amber-600"
												: "text-muted-foreground"
										}
									>
										{"  "}
										{STATUS_TEXT[status]}
									</Text>
								</Text>
								<Text className="text-muted-foreground text-xs">
									{ids
										.map((mid) => {
											const s = issue.stances[mid];
											if (!s) return `${name(mid)} 未表态`;
											return `${name(mid)} ${s.stance}${s.was ? `（原来${s.was}）` : ""}`;
										})
										.join("；")}
								</Text>
							</View>
						);
					})}
				</View>
			) : null}
		</View>
	);
}
