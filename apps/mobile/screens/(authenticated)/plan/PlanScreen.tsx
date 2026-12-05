import { prompt } from "@superset/alert-prompt";
import { randomUUID } from "expo-crypto";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useState } from "react";
import {
	Alert,
	KeyboardAvoidingView,
	Pressable,
	RefreshControl,
	ScrollView,
	TextInput,
	View,
} from "react-native";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/useTheme";
import { showActionSheet } from "@/lib/action-sheet";
import { env } from "@/lib/env";
import { shiftDate } from "./utils";

/** The shapes the API's /api/daily-plan reads and writes (apps/api). */
type Status = "todo" | "in_progress" | "done" | "dropped";
interface PlanItem {
	id: string;
	priority: "P0" | "P1" | "P2";
	title: string;
	notes?: string;
	status: Status;
	subtasks?: { id: string; title: string; done: boolean }[];
	workspaces?: { id: string; name: string }[];
	workspaceName?: string | null;
}
interface DayRecord {
	date: string;
	items: PlanItem[];
	reviewNote: string;
	[key: string]: unknown;
}

const NEXT: Record<Status, Status> = {
	todo: "in_progress",
	in_progress: "done",
	done: "todo",
	dropped: "todo",
};
const MARK: Record<Status, string> = {
	todo: "○",
	in_progress: "◐",
	done: "●",
	dropped: "⊘",
};
const STATUS_TEXT: Record<Status, string> = {
	todo: "待办",
	in_progress: "进行中",
	done: "完成",
	dropped: "放弃",
};

const planUrl = (query: string) =>
	`${env.EXPO_PUBLIC_API_URL.replace(/\/$/, "")}/api/daily-plan?${query}`;

/** A day of the plan from 计划与复盘: tap a goal to move it along, tick its subtasks. */
export function PlanScreen() {
	const theme = useTheme();
	const [today, setToday] = useState<string | null>(null);
	// The review being typed; null while it matches what is saved.
	const [review, setReview] = useState<string | null>(null);
	const [date, setDate] = useState<string | null>(null);
	const [day, setDay] = useState<DayRecord | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [refreshing, setRefreshing] = useState(false);

	const load = useCallback(async (target: string | null) => {
		try {
			const res = await fetch(
				planUrl(`view=day${target ? `&date=${target}` : ""}`),
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const body = (await res.json()) as { day: DayRecord; today: string };
			setToday(body.today);
			setDate(body.day.date);
			setDay(body.day);
			setReview(null);
			setError(null);
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		}
	}, []);

	useEffect(() => {
		void load(null);
	}, [load]);

	const save = async (next: DayRecord) => {
		const before = day;
		setDay(next);
		try {
			const res = await fetch(planUrl("view=day"), {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ view: "day", day: next }),
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const body = (await res.json()) as { day: DayRecord };
			setDay(body.day);
		} catch (e) {
			setDay(before);
			Alert.alert("没有保存", e instanceof Error ? e.message : String(e));
		}
	};
	const patchItem = (id: string, fn: (item: PlanItem) => PlanItem) => {
		if (!day) return;
		void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
		void save({
			...day,
			items: day.items.map((it) => (it.id === id ? fn(it) : it)),
		});
	};

	const addGoal = async () => {
		if (!day) return;
		const title = (
			await prompt({ title: "加一个目标", confirmText: "下一步" })
		)?.trim();
		if (!title) return;
		const priorities = ["P0", "P1", "P2"] as const;
		showActionSheet(
			{
				options: ["P0 · 必须做完", "P1 · 应该做", "P2 · 有空再做", "取消"],
				cancelButtonIndex: 3,
			},
			(index) => {
				const priority = priorities[index];
				if (!priority) return;
				void save({
					...day,
					items: [
						...day.items,
						{ id: randomUUID(), priority, title, status: "todo", subtasks: [] },
					],
				});
			},
		);
	};
	const saveReview = () => {
		if (!day || review === null || review === (day.reviewNote ?? "")) return;
		void save({ ...day, reviewNote: review });
	};

	if (!day || !date) {
		return (
			<View className="bg-background flex-1 items-center justify-center p-8">
				{error ? (
					<Text className="text-muted-foreground text-center">
						读不到计划：{error}
					</Text>
				) : (
					<Spinner className="size-5" />
				)}
			</View>
		);
	}

	const items = day.items.filter((it) => it.status !== "dropped");
	const done = items.filter((it) => it.status === "done").length;

	return (
		<KeyboardAvoidingView className="bg-background flex-1" behavior="padding">
			<ScrollView
				className="bg-background flex-1"
				contentInsetAdjustmentBehavior="automatic"
				keyboardShouldPersistTaps="handled"
				contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }}
				refreshControl={
					<RefreshControl
						refreshing={refreshing}
						onRefresh={async () => {
							setRefreshing(true);
							await load(date);
							setRefreshing(false);
						}}
					/>
				}
			>
				<View className="flex-row items-center gap-3">
					<Pressable
						hitSlop={12}
						onPress={() => void load(shiftDate(date, -1))}
					>
						<Text className="text-primary text-lg">‹</Text>
					</Pressable>
					<Text className="flex-1 text-center font-medium">
						{date}
						{date === today ? "（今天）" : ""}
					</Text>
					<Pressable hitSlop={12} onPress={() => void load(shiftDate(date, 1))}>
						<Text className="text-primary text-lg">›</Text>
					</Pressable>
				</View>
				{date !== today && today ? (
					<Pressable onPress={() => void load(today)}>
						<Text className="text-primary text-center text-sm">回到今天</Text>
					</Pressable>
				) : null}
				<Text className="text-muted-foreground text-sm">
					{items.length === 0
						? "这一天还没有计划。在电脑上的「计划与复盘」里安排。"
						: `完成 ${done} / ${items.length}。点圆圈切换状态，点子任务打勾。`}
				</Text>
				{(["P0", "P1", "P2"] as const).map((priority) => {
					const group = items.filter((it) => it.priority === priority);
					if (group.length === 0) return null;
					return (
						<View key={priority} className="gap-2">
							<Text className="text-muted-foreground text-xs font-medium">
								{priority}
							</Text>
							{group.map((item) => (
								<View
									key={item.id}
									className="bg-card border-border gap-2 rounded-xl border px-3 py-3"
								>
									<Pressable
										className="flex-row items-start gap-3"
										onPress={() =>
											patchItem(item.id, (it) => ({
												...it,
												status: NEXT[it.status],
											}))
										}
									>
										<Text
											className={
												item.status === "done"
													? "text-primary text-lg"
													: "text-muted-foreground text-lg"
											}
										>
											{MARK[item.status]}
										</Text>
										<View className="flex-1">
											<Text
												className={
													item.status === "done"
														? "text-muted-foreground line-through"
														: ""
												}
											>
												{item.title}
											</Text>
											<Text className="text-muted-foreground mt-0.5 text-xs">
												{STATUS_TEXT[item.status]}
												{(item.workspaces ?? []).length > 0
													? ` · ${(item.workspaces ?? []).map((w) => w.name).join("、")}`
													: item.workspaceName
														? ` · ${item.workspaceName}`
														: ""}
											</Text>
										</View>
									</Pressable>
									{(item.subtasks ?? []).map((sub) => (
										<Pressable
											key={sub.id}
											className="flex-row items-center gap-2 pl-8"
											onPress={() =>
												patchItem(item.id, (it) => ({
													...it,
													subtasks: (it.subtasks ?? []).map((s) =>
														s.id === sub.id ? { ...s, done: !s.done } : s,
													),
												}))
											}
										>
											<Text className="text-muted-foreground">
												{sub.done ? "☑" : "☐"}
											</Text>
											<Text
												className={
													sub.done
														? "text-muted-foreground flex-1 text-sm line-through"
														: "flex-1 text-sm"
												}
											>
												{sub.title}
											</Text>
										</Pressable>
									))}
								</View>
							))}
						</View>
					);
				})}
				<Pressable
					onPress={() => void addGoal()}
					className="border-border items-center rounded-xl border border-dashed py-3"
				>
					<Text className="text-primary font-medium">＋ 加目标</Text>
				</Pressable>
				<View className="gap-1">
					<Text className="text-muted-foreground text-xs font-medium">
						复盘
					</Text>
					<TextInput
						className="bg-card border-border min-h-32 rounded-xl border p-3 text-[15px]"
						style={{ textAlignVertical: "top", color: theme.foreground }}
						placeholder="今天做成了什么、卡在哪、明天先做什么。可以点键盘上的麦克风直接说。"
						placeholderTextColor={theme.mutedForeground}
						multiline
						value={review ?? day.reviewNote ?? ""}
						onChangeText={setReview}
						onBlur={saveReview}
					/>
					{review !== null && review !== (day.reviewNote ?? "") ? (
						<Pressable onPress={saveReview} className="self-end px-1 py-1.5">
							<Text className="text-primary text-sm font-medium">保存复盘</Text>
						</Pressable>
					) : null}
				</View>
			</ScrollView>
		</KeyboardAvoidingView>
	);
}
