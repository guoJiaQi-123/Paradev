import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
	Alert,
	KeyboardAvoidingView,
	Pressable,
	ScrollView,
	TextInput,
	View,
} from "react-native";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/useTheme";
import {
	roomApi,
	useHostRooms,
	useRoomHosts,
} from "./hooks/useDiscussionRooms";

const DRAFT_KEY = "discussion-new-draft";

/**
 * A new discussion from the phone: write the topic, and it starts with the
 * latest room's lineup — the same participants, models, workspace and pace.
 * Choosing different people stays on the desktop.
 */
export function NewDiscussionScreen() {
	const router = useRouter();
	const theme = useTheme();
	const { hosts, loading } = useRoomHosts();
	const { results } = useHostRooms(hosts, null);
	const [topic, setTopic] = useState("");
	const [parallel, setParallel] = useState<boolean | null>(null);
	const [starting, setStarting] = useState(false);

	useEffect(() => {
		void AsyncStorage.getItem(DRAFT_KEY).then((draft) => {
			if (draft) setTopic((current) => current || draft);
		});
	}, []);
	const editTopic = (text: string) => {
		setTopic(text);
		void AsyncStorage.setItem(DRAFT_KEY, text);
	};

	const template = useMemo(
		() =>
			hosts
				.flatMap((host) =>
					(results[host.hostId]?.rooms ?? []).map((room) => ({ room, host })),
				)
				.sort((a, b) => b.room.createdAt - a.room.createdAt)[0] ?? null,
		[hosts, results],
	);
	const members = template?.room.members.filter((m) => !m.removed) ?? [];
	const isParallel =
		parallel ?? (template?.room.turnOrder ?? "parallel") === "parallel";

	const start = async () => {
		if (!template || !topic.trim()) return;
		const { room, host } = template;
		setStarting(true);
		try {
			const id = await roomApi(host.url).create.mutate({
				topic: topic.trim(),
				workspaceId: room.workspaceId,
				hostId: room.hostId,
				organizationId: room.organizationId,
				workspaceLabel: room.workspaceLabel,
				mode: room.mode,
				turnOrder: isParallel ? "parallel" : "sequential",
				roundsTarget: room.roundsTarget,
				researchFirst: room.researchFirst ?? false,
				members: members.map((m) => ({
					nickname: m.nickname,
					agentId: m.agentId,
					agentLabel: m.agentLabel,
					harness: m.harness,
					modelId: m.modelId,
					modelLabel: m.modelLabel,
				})),
				start: true,
			});
			void AsyncStorage.removeItem(DRAFT_KEY);
			router.replace({
				pathname: "/(authenticated)/discussions/[host]/[id]",
				params: { host: host.hostId, id },
			});
		} catch (error) {
			Alert.alert(
				"没能开始讨论",
				error instanceof Error ? error.message : String(error),
			);
		} finally {
			setStarting(false);
		}
	};

	if (loading || (hosts.length > 0 && Object.keys(results).length === 0)) {
		return (
			<View className="bg-background flex-1 items-center justify-center">
				<Spinner className="size-5" />
			</View>
		);
	}
	if (!template) {
		return (
			<View className="bg-background flex-1 items-center justify-center p-8">
				<Text className="text-muted-foreground text-center">
					还没有可以沿用的阵容。先在电脑上开一次讨论，手机上新建时会沿用那次的参与者和工作区。
				</Text>
			</View>
		);
	}

	return (
		<KeyboardAvoidingView className="bg-background flex-1" behavior="padding">
			<ScrollView
				contentInsetAdjustmentBehavior="automatic"
				keyboardShouldPersistTaps="handled"
				contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }}
			>
				<TextInput
					className="bg-card border-border text-foreground min-h-40 rounded-xl border p-3 text-[15px]"
					style={{ textAlignVertical: "top", color: theme.foreground }}
					placeholder="讨论什么？把背景、要回答的问题、已知的约束都写上。"
					placeholderTextColor={theme.mutedForeground}
					multiline
					value={topic}
					onChangeText={editTopic}
					autoFocus
				/>
				<View className="gap-1">
					<Text className="text-muted-foreground text-xs font-medium">
						沿用上一次的阵容
					</Text>
					<Text className="text-sm">
						{members
							.map((m) =>
								m.modelLabel ? `${m.nickname}（${m.modelLabel}）` : m.nickname,
							)
							.join("、")}
					</Text>
					<Text className="text-muted-foreground text-xs">
						{template.room.workspaceLabel} · {template.host.name} ·{" "}
						{template.room.roundsTarget} 轮
						{template.room.researchFirst ? " · 先调研" : ""}
					</Text>
				</View>
				<View className="flex-row gap-2">
					{[
						{ label: "同时发言", value: true },
						{ label: "轮流发言", value: false },
					].map((option) => (
						<Pressable
							key={option.label}
							onPress={() => setParallel(option.value)}
							className={`rounded-full border px-3 py-1.5 ${isParallel === option.value ? "border-primary bg-primary/10" : "border-border"}`}
						>
							<Text className="text-sm">{option.label}</Text>
						</Pressable>
					))}
				</View>
				<Pressable
					disabled={!topic.trim() || starting}
					onPress={() => void start()}
					className={`bg-primary items-center rounded-xl py-3 ${!topic.trim() || starting ? "opacity-50" : ""}`}
				>
					<Text className="text-primary-foreground font-medium">
						{starting ? "正在开始…" : "开始讨论"}
					</Text>
				</Pressable>
			</ScrollView>
		</KeyboardAvoidingView>
	);
}
