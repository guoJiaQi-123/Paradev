import { prompt } from "@superset/alert-prompt";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
	Alert,
	KeyboardAvoidingView,
	Pressable,
	RefreshControl,
	ScrollView,
	type ScrollViewInstance,
	TextInput,
	View,
} from "react-native";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/useTheme";
import { showActionSheet } from "@/lib/action-sheet";
import { apiFetch } from "@/lib/apiFetch";
import {
	type DayPlan,
	type DayRecord,
	fetchDayPlan,
	isOpenGoal,
	type PlanItem,
	planPath,
	postPlan,
	type PlanStatus as Status,
} from "@/lib/daily-plan";
import { GoalActivityLine } from "./components/GoalActivityLine";
import { PlanNotice } from "./components/PlanNotice";
import { ProjectList } from "./components/ProjectList";
import { ReviewComposer } from "./components/ReviewComposer";
import { shiftDate } from "./utils";

/** How many goals a day should push; more is a list, not a plan. */
const FOCUS = 3;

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

/**
 * A day of the plan from 计划与复盘: today's few goals, the week's goals to
 * pick them from, what ran today, and the review drafted from it. Opened from
 * the Feishu cards with `focus=pick` or `focus=review`.
 */
export function PlanScreen() {
	const theme = useTheme();
	const { focus } = useLocalSearchParams<{ focus?: string }>();
	const queryClient = useQueryClient();
	// The review being typed; null while it matches what is saved.
	const [review, setReview] = useState<string | null>(null);
	const [plan, setPlan] = useState<DayPlan | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [refreshing, setRefreshing] = useState(false);
	const scrollRef = useRef<ScrollViewInstance>(null);
	const sectionY = useRef<{ pick?: number; review?: number }>({});
	const scrolledFor = useRef<string | null>(null);
	const day = plan?.day ?? null;
	const date = day?.date ?? null;
	const today = plan?.today ?? null;
	const setDay = (next: DayRecord | null) =>
		setPlan((current) =>
			current && next ? { ...current, day: next } : current,
		);

	const load = useCallback(async (target: string | null) => {
		try {
			setPlan(await fetchDayPlan(target));
			setReview(null);
			setError(null);
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		}
	}, []);

	useEffect(() => {
		void load(null);
	}, [load]);

	const scrollTo = (section: "pick" | "review", y: number) => {
		sectionY.current[section] = y;
		if (focus !== section || scrolledFor.current === section) return;
		scrolledFor.current = section;
		requestAnimationFrame(() =>
			scrollRef.current?.scrollTo({ y: Math.max(0, y - 16), animated: true }),
		);
	};

	const act = async (body: Record<string, unknown>) => {
		if (!date) return;
		void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
		try {
			await postPlan({ ...body, date });
			await load(date);
			void queryClient.invalidateQueries({ queryKey: ["daily-plan"] });
		} catch (e) {
			Alert.alert("没有保存", e instanceof Error ? e.message : String(e));
		}
	};

	const save = async (next: DayRecord) => {
		const before = day;
		setDay(next);
		try {
			const res = await apiFetch(planPath("view=day"), {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ view: "day", day: next }),
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const body = (await res.json()) as { day: DayRecord };
			setDay(body.day);
			void queryClient.invalidateQueries({ queryKey: ["daily-plan"] });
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

	if (!plan || !day || !date) {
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
	const isToday = date === today;
	const todayTitles = new Set(
		items.map((item) => item.title.trim().toLowerCase()),
	);
	const openToday = items.filter(isOpenGoal).length;
	const pendingCarry = plan.carryOver.items.filter(
		(item) => !todayTitles.has(item.title.trim().toLowerCase()),
	);
	const projects = plan.projects.filter((item) => item.status !== "dropped");

	return (
		<KeyboardAvoidingView className="bg-background flex-1" behavior="padding">
			<ScrollView
				ref={scrollRef}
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
				{isToday && plan.longRunning.length > 0 ? (
					<PlanNotice
						text={`${plan.longRunning.length} 个目标已经连着排了 3 天以上，更像要做几周的项目。收进「本周核心目标」，今天只挑 ${FOCUS} 个推进？`}
						action="收进本周"
						onPress={() =>
							void act({ action: "promote-to-week", itemIds: plan.longRunning })
						}
					/>
				) : null}
				{isToday && pendingCarry.length > 0 ? (
					<PlanNotice
						text={`${plan.carryOver.fromDate ?? "上一天"} 还有 ${pendingCarry.length} 项没做完。顺延过来，连着 3 天以上的收进「本周核心目标」。`}
						action="顺延"
						onPress={() => void act({ action: "carry-over" })}
					/>
				) : null}
				<Text className="text-muted-foreground text-sm">
					{items.length === 0
						? isToday && projects.length > 0
							? `今天还没挑要推进的目标，从下面的「本周核心目标」里挑 ${FOCUS} 个。`
							: "这一天还没有计划。"
						: isToday
							? `今天推进 ${openToday} 个，完成 ${done} 个。点圆圈切换状态，点子任务打勾。`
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
											<GoalActivityLine
												sessions={plan.activity.goals[item.id]}
											/>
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
				{projects.length > 0 ? (
					<View
						className="gap-2"
						onLayout={(event) => scrollTo("pick", event.nativeEvent.layout.y)}
					>
						<Text className="text-muted-foreground text-xs font-medium">
							本周核心目标
							{isToday && openToday >= FOCUS ? ` · 今天已排 ${FOCUS} 个` : ""}
						</Text>
						<ProjectList
							projects={projects}
							activity={plan.activity.goals}
							todayTitles={todayTitles}
							full={!isToday || openToday >= FOCUS}
							onPick={(project) =>
								void act({ action: "pick-today", itemId: project.id })
							}
						/>
					</View>
				) : null}
				{plan.activity.unplanned.length > 0 ? (
					<View className="gap-1">
						<Text className="text-muted-foreground text-xs font-medium">
							计划外
						</Text>
						{plan.activity.unplanned.map((workspace) => (
							<Text key={workspace.workspaceId} className="text-sm">
								{workspace.name}
								<Text className="text-muted-foreground text-sm">
									{" · "}
									{[...new Set(workspace.sessions.map((s) => s.title))].join(
										"、",
									)}
								</Text>
							</Text>
						))}
					</View>
				) : null}
				<View
					className="gap-1"
					onLayout={(event) => scrollTo("review", event.nativeEvent.layout.y)}
				>
					<Text className="text-muted-foreground text-xs font-medium">
						复盘
					</Text>
					{(day.reviewNote ?? "").trim() === "" && review === null ? (
						<ReviewComposer
							key={date}
							draft={plan.reviewDraft}
							focus={focus === "review"}
							onSubmit={(written) =>
								void act({ action: "write-review", ...written })
							}
						/>
					) : null}
					{(day.reviewNote ?? "").trim() === "" && review === null ? null : (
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
					)}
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
