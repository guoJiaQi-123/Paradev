import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { toast } from "@superset/ui/sonner";
import { cn } from "@superset/ui/utils";
import { useLiveQuery } from "@tanstack/react-db";
import { useQueries } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
	ArrowRight,
	Calendar,
	CheckCircle2,
	ChevronLeft,
	ChevronRight,
	Circle,
	Clock,
	ExternalLink,
	Folder,
	GripVertical,
	Link2,
	ListTree,
	Loader2,
	Play,
	Plus,
	RefreshCw,
	Repeat,
	Sparkles,
	Trash2,
	Unlink,
	UploadCloud,
	X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useHostProjects } from "renderer/hooks/host-projects/useHostProjects";
import {
	getTerminalAgentBindingsQueryKey,
	type TerminalAgentBinding,
} from "renderer/hooks/host-service/useTerminalAgentBindings";
import { deriveTerminalAgentStatus } from "renderer/hooks/host-service/useTerminalAgentStatuses";
import { apiFetch } from "renderer/lib/apiFetch";
import { getHostServiceClientByUrl } from "renderer/lib/host-service-client";
import { hostQueryFn } from "renderer/lib/hostQueryFn";
import { useCollections } from "renderer/routes/_authenticated/providers/CollectionsProvider";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { useTagFolderWorkspaces } from "renderer/routes/_authenticated/providers/TagFolderWorkspacesProvider";
import {
	deriveTagFolders,
	useTagFolderContext,
} from "renderer/routes/_authenticated/utils/workspaceTagFolders";
import { useNotificationStore } from "renderer/stores/notifications";
import { EditableSubtaskTitle } from "./EditableSubtaskTitle";
import { GoalActivity } from "./GoalActivity";
import { useLaunchGoalWorkspace } from "./hooks/useLaunchGoalWorkspace";
import { useToday } from "./hooks/useToday";
import { MonthCalendarView } from "./MonthCalendarView";
import {
	type DailySummary,
	type DayPlanInsights,
	type DayPlanRecord,
	EMPTY_INSIGHTS,
	formatDayLabel,
	formatMonthLabel,
	getIsoWeekKey,
	getItemWorkspaces,
	type MonthDaySummary,
	type MonthPlanRecord,
	makeId,
	nextStatus,
	type PlanGroupLink,
	type PlanItem,
	type PlanItemStatus,
	type PlanPriority,
	type PlanViewMode,
	type PlanWorkspaceLink,
	PRIORITY_META,
	RECURRING_DAYS,
	RECURRING_OPTIONS,
	type RecurringFrequency,
	type RecurringRule,
	shiftDate,
	shiftMonthKey,
	shiftWeekKey,
	subtaskProgress,
	todayBeijing,
	type WeekPlanRecord,
	withItemWorkspaces,
} from "./types";
import { WeekBoardView } from "./WeekBoardView";
import { WeekGoalPicker } from "./WeekGoalPicker";

interface SyncConflictState {
	col: "plan" | "review";
	view: "day" | "week";
	current: string;
	url?: string;
}

export function DailyPlanPage() {
	const navigate = useNavigate();
	const collections = useCollections();
	const { workspaces: allWorkspaces, cache: hostWorkspacesCache } =
		useHostWorkspaces();
	const { projects: hostProjects } = useHostProjects();
	const { workspaces: tagFolderWorkspaces } = useTagFolderWorkspaces();
	const tagFolderContext = useTagFolderContext();
	const terminalSeenAt = useNotificationStore((state) => state.terminalSeenAt);

	const { data: storedSidebarSections = [] } = useLiveQuery(
		(q) =>
			q
				.from({ sidebarSections: collections.sidebarSections })
				.orderBy(({ sidebarSections }) => sidebarSections.tabOrder, "asc")
				.orderBy(({ sidebarSections }) => sidebarSections.sectionId, "asc")
				.select(({ sidebarSections }) => ({
					sectionId: sidebarSections.sectionId,
					projectId: sidebarSections.projectId,
					name: sidebarSections.name,
					createdAt: sidebarSections.createdAt,
					isCollapsed: sidebarSections.isCollapsed,
					tabOrder: sidebarSections.tabOrder,
					color: sidebarSections.color,
					tag: sidebarSections.tag,
				})),
		[collections],
	);

	const today = useToday();
	const [view, setView] = useState<PlanViewMode>("day");
	const [date, setDate] = useState<string>(() => todayBeijing());
	const [weekKey, setWeekKey] = useState<string>(() =>
		getIsoWeekKey(todayBeijing()),
	);
	const [monthKey, setMonthKey] = useState<string>(() =>
		todayBeijing().slice(0, 7),
	);

	const [dayPlan, setDayPlan] = useState<DayPlanRecord | null>(null);
	const [carryOver, setCarryOver] = useState<{
		fromDate: string | null;
		items: PlanItem[];
	}>({ fromDate: null, items: [] });

	const [insights, setInsights] = useState<DayPlanInsights>(EMPTY_INSIGHTS);
	const [weekPlan, setWeekPlan] = useState<WeekPlanRecord | null>(null);
	const [dailySummaries, setDailySummaries] = useState<DailySummary[]>([]);

	const [monthPlan, setMonthPlan] = useState<MonthPlanRecord | null>(null);
	const [monthDays, setMonthDays] = useState<MonthDaySummary[]>([]);

	// Recurring rules state
	const [recurringRules, setRecurringRules] = useState<RecurringRule[]>([]);
	const [recurringOpen, setRecurringOpen] = useState(false);
	const [recTitle, setRecTitle] = useState("");
	const [recPriority, setRecPriority] = useState<PlanPriority>("P1");
	const [recFreq, setRecFreq] = useState<RecurringFrequency>("daily");
	const [recDays, setRecDays] = useState<number>(30);
	const [creatingRec, setCreatingRec] = useState(false);
	const [quickRepeat, setQuickRepeat] = useState<
		"once" | "daily30" | "weekdays30" | "weekly30"
	>("once");

	const [loading, setLoading] = useState(false);
	const [saving, setSaving] = useState(false);
	const [syncingCol, setSyncingCol] = useState<"plan" | "review" | null>(null);
	const [syncConflict, setSyncConflict] = useState<SyncConflictState | null>(
		null,
	);
	const [error, setError] = useState<string | null>(null);

	// New item / subtask UI states
	const [newPriority, setNewPriority] = useState<PlanPriority>("P0");
	const [newTitle, setNewTitle] = useState("");
	const [newTomorrow, setNewTomorrow] = useState("");
	const [linkingItemId, setLinkingItemId] = useState<string | null>(null);
	const [expandedGroupKey, setExpandedGroupKey] = useState<string | null>(null);
	const [editingItemId, setEditingItemId] = useState<string | null>(null);
	const [editingTitle, setEditingTitle] = useState("");
	const [editingNotes, setEditingNotes] = useState("");
	const [addingSubtaskForId, setAddingSubtaskForId] = useState<string | null>(
		null,
	);
	const [subtaskDraft, setSubtaskDraft] = useState("");
	// Goal whose subtask title is being renamed; its row must not be draggable meanwhile.
	const [editingSubForId, setEditingSubForId] = useState<string | null>(null);
	const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
	const [dragOverTarget, setDragOverTarget] = useState<
		| { kind: "item"; itemId: string; position: "before" | "after" }
		| { kind: "group"; priority: PlanPriority }
		| null
	>(null);

	const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const fetchDay = useCallback(async (targetDate: string) => {
		setLoading(true);
		setError(null);
		try {
			const res = await apiFetch(
				`/api/daily-plan?view=day&date=${encodeURIComponent(targetDate)}`,
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const data = (await res.json()) as {
				day: DayPlanRecord;
				carryOver: { fromDate: string | null; items: PlanItem[] };
				weekKey: string;
			} & Partial<DayPlanInsights>;
			setDayPlan(data.day);
			setCarryOver(data.carryOver ?? { fromDate: null, items: [] });
			setInsights({
				projects: data.projects ?? [],
				activity: data.activity ?? EMPTY_INSIGHTS.activity,
				reviewDraft: data.reviewDraft ?? [],
				longRunning: data.longRunning ?? [],
			});
		} catch (err) {
			setError(err instanceof Error ? err.message : "加载日计划失败");
		} finally {
			setLoading(false);
		}
	}, []);

	const fetchWeek = useCallback(async (targetWeek: string) => {
		setLoading(true);
		setError(null);
		try {
			const res = await apiFetch(
				`/api/daily-plan?view=week&week=${encodeURIComponent(targetWeek)}`,
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const data = (await res.json()) as {
				week: WeekPlanRecord;
				dailySummaries: DailySummary[];
			};
			setWeekPlan(data.week);
			setDailySummaries(data.dailySummaries ?? []);
		} catch (err) {
			setError(err instanceof Error ? err.message : "加载周看板失败");
		} finally {
			setLoading(false);
		}
	}, []);

	const fetchMonth = useCallback(async (targetMonth: string) => {
		setLoading(true);
		setError(null);
		try {
			const res = await apiFetch(
				`/api/daily-plan?view=month&month=${encodeURIComponent(targetMonth)}`,
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const data = (await res.json()) as {
				monthPlan: MonthPlanRecord;
				days: MonthDaySummary[];
			};
			setMonthPlan(data.monthPlan);
			setMonthDays(data.days ?? []);
		} catch (err) {
			setError(err instanceof Error ? err.message : "加载月视图失败");
		} finally {
			setLoading(false);
		}
	}, []);

	const fetchRecurring = useCallback(async () => {
		try {
			const res = await apiFetch("/api/daily-plan?view=recurring");
			if (!res.ok) return;
			const data = (await res.json()) as { rules?: RecurringRule[] };
			setRecurringRules(data.rules ?? []);
		} catch {
			// ignore
		}
	}, []);

	useEffect(() => {
		void fetchRecurring();
	}, [fetchRecurring]);

	useEffect(() => {
		if (view === "day") void fetchDay(date);
		else if (view === "week") void fetchWeek(weekKey);
		else void fetchMonth(monthKey);
	}, [view, date, weekKey, monthKey, fetchDay, fetchWeek, fetchMonth]);

	const putPlan = useCallback(
		(payload: Record<string, unknown>, immediate = false) => {
			if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
			const run = async () => {
				setSaving(true);
				try {
					const res = await apiFetch("/api/daily-plan", {
						method: "PUT",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify(payload),
					});
					if (!res.ok) throw new Error(`HTTP ${res.status}`);
				} catch (err) {
					toast.error(
						err instanceof Error ? `保存失败：${err.message}` : "保存失败",
					);
				} finally {
					setSaving(false);
				}
			};
			if (immediate) void run();
			else saveTimerRef.current = setTimeout(() => void run(), 450);
		},
		[],
	);

	const persistDay = useCallback(
		(next: DayPlanRecord, immediate = false) => {
			setDayPlan(next);
			putPlan({ view: "day", day: next }, immediate);
		},
		[putPlan],
	);

	const persistWeek = useCallback(
		(next: WeekPlanRecord, immediate = false) => {
			setWeekPlan(next);
			putPlan({ view: "week", week: next }, immediate);
		},
		[putPlan],
	);

	const persistMonth = useCallback(
		(next: MonthPlanRecord, immediate = false) => {
			setMonthPlan(next);
			putPlan({ view: "month", month: next }, immediate);
		},
		[putPlan],
	);

	const persistDayFromWeekBoard = useCallback(
		(nextDay: DayPlanRecord) => {
			setDailySummaries((prev) =>
				prev.map((d) => {
					if (d.date !== nextDay.date) return d;
					const active = nextDay.items.filter((it) => it.status !== "dropped");
					return {
						...d,
						total: active.length,
						done: active.filter((it) => it.status === "done").length,
						inProgress: active.filter((it) => it.status === "in_progress")
							.length,
						todo: active.filter((it) => it.status === "todo").length,
						items: active,
						record: nextDay,
					};
				}),
			);
			putPlan({ view: "day", day: nextDay }, true);
		},
		[putPlan],
	);

	const handleOpenWorkspace = useCallback(
		(workspaceId: string) => {
			void navigate({
				to: "/workspace/$workspaceId",
				params: { workspaceId },
			});
		},
		[navigate],
	);

	const handleLaunchWorkspaceForItem = useLaunchGoalWorkspace();

	const postLink = useCallback(
		(
			action: "link-workspace" | "unlink-workspace",
			target: { view: PlanViewMode; key: string },
			itemId: string,
			workspace: PlanWorkspaceLink,
		) => {
			void apiFetch("/api/daily-plan", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ action, ...target, itemId, workspace }),
			}).catch(() => {});
		},
		[],
	);

	const handleCreateRecurring = useCallback(
		async (params: {
			title: string;
			priority: PlanPriority;
			frequency: RecurringFrequency;
			days: number;
			startDate?: string;
		}) => {
			const title = params.title.trim();
			if (!title) return;
			setCreatingRec(true);
			try {
				const res = await apiFetch("/api/daily-plan", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						action: "create-recurring",
						rule: {
							title,
							priority: params.priority,
							frequency: params.frequency,
							days: params.days,
							startDate: params.startDate ?? date,
						},
					}),
				});
				const data = (await res.json()) as {
					ok?: boolean;
					createdCount?: number;
					error?: string;
				};
				if (!res.ok || !data.ok) {
					toast.error(data.error ?? "创建周期任务失败");
					return;
				}
				toast.success(
					`已创建周期任务「${title}」，已写入未来 ${data.createdCount ?? 0} 天`,
				);
				void fetchRecurring();
				if (view === "day") void fetchDay(date);
				else if (view === "week") void fetchWeek(weekKey);
				else void fetchMonth(monthKey);
			} catch (err) {
				toast.error(
					err instanceof Error ? `创建失败：${err.message}` : "创建失败",
				);
			} finally {
				setCreatingRec(false);
			}
		},
		[
			date,
			weekKey,
			monthKey,
			view,
			fetchRecurring,
			fetchDay,
			fetchWeek,
			fetchMonth,
		],
	);

	const handleMakeRecurring = useCallback(
		async (
			item: PlanItem,
			dayKey: string,
			frequency: RecurringFrequency,
		): Promise<Pick<PlanItem, "recurringId" | "source"> | null> => {
			try {
				const res = await apiFetch("/api/daily-plan", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						action: "make-recurring",
						date: dayKey,
						itemId: item.id,
						rule: { frequency, days: RECURRING_DAYS },
					}),
				});
				const data = (await res.json()) as {
					ok?: boolean;
					day?: DayPlanRecord;
					createdCount?: number;
					error?: string;
				};
				const saved = data.day?.items.find((x) => x.id === item.id);
				if (!res.ok || !data.ok || !saved) {
					toast.error(
						res.status === 404
							? "这个目标还没保存好，稍等一下再试"
							: (data.error ?? "转成周期任务失败"),
					);
					return null;
				}
				toast.success(
					`「${item.title}」改成了周期任务，排进了之后 ${data.createdCount ?? 0} 天`,
				);
				void fetchRecurring();
				return { recurringId: saved.recurringId, source: saved.source };
			} catch (err) {
				toast.error(
					err instanceof Error ? `转换失败：${err.message}` : "转换失败",
				);
				return null;
			}
		},
		[fetchRecurring],
	);

	const handleDeleteRecurring = useCallback(
		async (rule: RecurringRule) => {
			try {
				const res = await apiFetch("/api/daily-plan", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						action: "delete-recurring",
						ruleId: rule.id,
						removeFuture: true,
					}),
				});
				const data = (await res.json()) as {
					ok?: boolean;
					removedCount?: number;
					error?: string;
				};
				if (!res.ok || !data.ok) {
					toast.error(data.error ?? "停止周期任务失败");
					return;
				}
				toast.success(
					`已停止「${rule.title}」，清理了 ${data.removedCount ?? 0} 条未来未完成任务`,
				);
				void fetchRecurring();
				if (view === "day") void fetchDay(date);
				else if (view === "week") void fetchWeek(weekKey);
				else void fetchMonth(monthKey);
			} catch (err) {
				toast.error(
					err instanceof Error ? `操作失败：${err.message}` : "操作失败",
				);
			}
		},
		[
			date,
			weekKey,
			monthKey,
			view,
			fetchRecurring,
			fetchDay,
			fetchWeek,
			fetchMonth,
		],
	);

	const handleCarryItemToNextDay = useCallback(
		async (fromDate: string, item: PlanItem) => {
			try {
				const res = await apiFetch("/api/daily-plan", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						action: "carry-to-next-day",
						fromDate,
						item,
					}),
				});
				const result = (await res.json()) as {
					ok?: boolean;
					alreadyExists?: boolean;
					toDate?: string;
					day?: DayPlanRecord;
					error?: string;
				};
				if (!res.ok || !result.ok) {
					toast.error(result.error ?? "平移到明天失败");
					return;
				}
				const toDate = result.toDate ?? shiftDate(fromDate, 1);
				if (result.day && view === "week") {
					const nextDay = result.day;
					setDailySummaries((prev) =>
						prev.map((d) => {
							if (d.date !== nextDay.date) return d;
							const active = nextDay.items.filter(
								(it) => it.status !== "dropped",
							);
							return {
								...d,
								total: active.length,
								done: active.filter((it) => it.status === "done").length,
								inProgress: active.filter((it) => it.status === "in_progress")
									.length,
								todo: active.filter((it) => it.status === "todo").length,
								items: active,
								record: nextDay,
							};
						}),
					);
				}
				if (result.alreadyExists) {
					toast.info(`该目标已在 ${toDate.slice(5)} 的计划中`);
				} else {
					toast.success(
						`已平移到明天（${toDate.slice(5)}），保留子目标与工作区关联`,
					);
				}
			} catch (err) {
				toast.error(
					err instanceof Error ? `平移失败：${err.message}` : "平移失败",
				);
			}
		},
		[view],
	);

	const postDayAction = async (
		body: Record<string, unknown>,
		success: string,
	) => {
		if (!dayPlan) return;
		try {
			const res = await apiFetch("/api/daily-plan", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ ...body, date: dayPlan.date }),
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			await fetchDay(dayPlan.date);
			toast.success(success);
		} catch (err) {
			toast.error(
				err instanceof Error ? `没有保存：${err.message}` : "没有保存",
			);
		}
	};

	const handleCarryOver = () => {
		if (!dayPlan || carryOver.items.length === 0) return;
		void postDayAction(
			{ action: "carry-over" },
			"已顺延；连着 3 天以上的收进了本周核心目标",
		);
	};

	const handleGenerateDayReview = () => {
		if (!dayPlan) return;
		if (insights.reviewDraft.length > 0) {
			persistDay(
				{
					...dayPlan,
					reviewNote: `**做了什么**\n${insights.reviewDraft.join("\n")}`,
				},
				true,
			);
			toast.success("已按今天的会话写好「做了什么」，补一句学到了或下次改进");
			return;
		}
		const lines: string[] = [];
		const icon = (s: PlanItemStatus) =>
			s === "done" ? "✅" : s === "in_progress" ? "⏳" : "❓";
		for (const prio of ["P0", "P1", "P2"] as const) {
			const group = dayPlan.items.filter(
				(it) => it.priority === prio && it.status !== "dropped",
			);
			if (group.length === 0) continue;
			lines.push(prio);
			for (const it of group) {
				const note = it.notes?.trim() ? `：${it.notes.trim()}` : "";
				lines.push(`- ${icon(it.status)} ${it.title.trim()}${note}`);
				for (const sub of it.subtasks ?? []) {
					if (sub.title.trim()) {
						lines.push(`  - ${sub.done ? "✅" : "⏳"} ${sub.title.trim()}`);
					}
				}
			}
		}
		if (dayPlan.unplanned.length > 0) {
			lines.push("计划外");
			for (const u of dayPlan.unplanned) {
				lines.push(`- ${u.status === "done" ? "✅" : "⏳"} ${u.title.trim()}`);
			}
		}
		const carryForTomorrow = [
			...dayPlan.items
				.filter((it) => it.status === "todo" || it.status === "in_progress")
				.map((it) => it.title.trim()),
			...dayPlan.tomorrow.map((t) => t.trim()).filter(Boolean),
		];
		const uniqueTomorrow = [...new Set(carryForTomorrow)];
		if (uniqueTomorrow.length > 0) {
			lines.push("明天");
			for (const t of uniqueTomorrow) {
				lines.push(`- ${t}`);
			}
		}
		persistDay({ ...dayPlan, reviewNote: lines.join("\n") }, true);
		toast.success("已生成今日复盘草稿，可直接编辑");
	};

	const handleGenerateWeekReview = () => {
		if (!weekPlan) return;
		const lines: string[] = [];
		const icon = (s: PlanItemStatus) =>
			s === "done" ? "✅" : s === "in_progress" ? "⏳" : "❓";

		if (weekPlan.items.length > 0) {
			lines.push("本周目标进展");
			for (const it of weekPlan.items) {
				if (it.status === "dropped") continue;
				const note = it.notes?.trim() ? `：${it.notes.trim()}` : "";
				lines.push(
					`- ${icon(it.status)} [${it.priority}] ${it.title.trim()}${note}`,
				);
				for (const sub of it.subtasks ?? []) {
					if (sub.title.trim()) {
						lines.push(`  - ${sub.done ? "✅" : "⏳"} ${sub.title.trim()}`);
					}
				}
			}
		}

		const doneDaily = dailySummaries.flatMap((d) =>
			d.items
				.filter((it) => it.status === "done")
				.map((it) => `${d.weekday}：${it.title}`),
		);
		if (doneDaily.length > 0) {
			lines.push("每日已完成汇总");
			for (const entry of doneDaily) lines.push(`- ✅ ${entry}`);
		}

		const pendingDaily = dailySummaries.flatMap((d) =>
			d.items
				.filter((it) => it.status === "in_progress")
				.map((it) => `${d.weekday}：${it.title}`),
		);
		if (pendingDaily.length > 0) {
			lines.push("进行中 / 待延续");
			for (const entry of pendingDaily) lines.push(`- ⏳ ${entry}`);
		}

		persistWeek({ ...weekPlan, reviewNote: lines.join("\n") }, true);
		toast.success("已聚合本周复盘草稿");
	};

	const handleSyncLark = async (
		col: "plan" | "review",
		mode: "append" | "replace" | null = null,
	) => {
		if (view === "month") return;
		setSyncingCol(col);
		setSyncConflict(null);
		try {
			const res = await apiFetch("/api/daily-plan", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					action: "sync-lark",
					view,
					date,
					weekKey,
					col,
					mode,
				}),
			});
			const result = (await res.json()) as {
				ok: boolean;
				status: string;
				url?: string;
				current?: string;
				message?: string;
			};
			if (result.status === "conflict") {
				setSyncConflict({
					col,
					view,
					current: result.current ?? "",
					url: result.url,
				});
				return;
			}
			if (!result.ok) {
				toast.error(result.message ?? "同步飞书失败");
				return;
			}
			toast.success(
				result.status === "same"
					? "飞书文档里已经是最新内容"
					: `已同步${col === "plan" ? "计划" : "复盘"}到飞书文档`,
			);
			if (view === "day") void fetchDay(date);
			else void fetchWeek(weekKey);
		} catch (err) {
			toast.error(
				err instanceof Error ? `同步失败：${err.message}` : "同步失败",
			);
		} finally {
			setSyncingCol(null);
		}
	};

	const liveWorkspaceById = useMemo(
		() => new Map(allWorkspaces.map((ws) => [ws.id, ws])),
		[allWorkspaces],
	);

	const projectNameById = useMemo(
		() => new Map(hostProjects.map((p) => [p.projectKey, p.name])),
		[hostProjects],
	);

	const liveFolders = useMemo(() => {
		const derived = deriveTagFolders(
			storedSidebarSections,
			tagFolderWorkspaces,
			tagFolderContext,
		);
		return derived.map((section) => {
			const wsIds = tagFolderWorkspaces
				.filter(
					(ws) =>
						ws.projectId === section.projectId &&
						Array.isArray(ws.tags) &&
						Boolean(section.tag) &&
						ws.tags.includes(section.tag as string),
				)
				.map((ws) => ws.id);
			return {
				id: section.sectionId,
				name: section.name,
				tag: section.tag ?? null,
				projectId: section.projectId,
				projectName: projectNameById.get(section.projectId) ?? null,
				workspaceIds: wsIds,
			};
		});
	}, [
		storedSidebarSections,
		tagFolderWorkspaces,
		tagFolderContext,
		projectNameById,
	]);

	const liveFolderById = useMemo(
		() => new Map(liveFolders.map((f) => [f.id, f])),
		[liveFolders],
	);

	const resolveGroupWorkspaces = useCallback(
		(group: PlanGroupLink): Array<{ id: string; name: string }> => {
			const live =
				liveFolderById.get(group.id) ??
				(group.tag
					? liveFolders.find(
							(f) =>
								f.tag === group.tag &&
								(!group.projectId || f.projectId === group.projectId),
						)
					: undefined);
			if (!live) return [];
			return live.workspaceIds.map((id) => {
				const ws = liveWorkspaceById.get(id);
				return { id, name: ws?.name || ws?.branch || "工作区" };
			});
		},
		[liveFolderById, liveFolders, liveWorkspaceById],
	);

	const resolveGroupName = useCallback(
		(group: PlanGroupLink): string => {
			const live =
				liveFolderById.get(group.id) ??
				(group.tag
					? liveFolders.find(
							(f) =>
								f.tag === group.tag &&
								(!group.projectId || f.projectId === group.projectId),
						)
					: undefined);
			return live?.name || group.name || "未命名分组";
		},
		[liveFolderById, liveFolders],
	);

	const resolveWorkspaceName = useCallback(
		(workspaceId: string, fallback: string): string => {
			const live = liveWorkspaceById.get(workspaceId);
			return live?.name || live?.branch || fallback || "已关联工作区";
		},
		[liveWorkspaceById],
	);

	const allLinkedWorkspaceIdsForStatus = useMemo(() => {
		const ids = new Set<string>();
		const collectItem = (it: PlanItem) => {
			for (const w of getItemWorkspaces(it)) ids.add(w.id);
			for (const g of it.groups ?? []) {
				for (const gw of resolveGroupWorkspaces(g)) ids.add(gw.id);
			}
		};
		for (const it of dayPlan?.items ?? []) collectItem(it);
		for (const it of weekPlan?.items ?? []) collectItem(it);
		for (const d of dailySummaries) {
			for (const it of d.items) collectItem(it);
		}
		for (const it of monthPlan?.items ?? []) collectItem(it);
		return [...ids];
	}, [dayPlan, weekPlan, dailySummaries, monthPlan, resolveGroupWorkspaces]);

	const bindingQueries = useQueries({
		queries: allLinkedWorkspaceIdsForStatus.map((wsId) => {
			const liveWs = liveWorkspaceById.get(wsId);
			const hostUrl = liveWs
				? hostWorkspacesCache.resolveHostUrl(liveWs.hostId)
				: null;
			return {
				queryKey: getTerminalAgentBindingsQueryKey(wsId),
				queryFn: hostQueryFn(hostUrl, (resolvedHostUrl) =>
					getHostServiceClientByUrl(
						resolvedHostUrl,
					).terminalAgents.listByWorkspace.query({ workspaceId: wsId }),
				),
				enabled: Boolean(hostUrl),
				staleTime: 5_000,
				refetchInterval: 5_000,
			};
		}),
	});

	const workspaceActivityById = useMemo(() => {
		const map = new Map<string, "working" | "permission" | "idle">();
		for (let i = 0; i < allLinkedWorkspaceIdsForStatus.length; i += 1) {
			const wsId = allLinkedWorkspaceIdsForStatus[i];
			const rows = (bindingQueries[i]?.data ?? []) as TerminalAgentBinding[];
			let state: "working" | "permission" | "idle" = "idle";
			for (const b of rows) {
				const st = deriveTerminalAgentStatus({
					lastEventType: b.lastEventType,
					lastEventAt: b.lastEventAt,
					lastSeenAt: terminalSeenAt[b.terminalId],
				});
				if (st === "permission") {
					state = "permission";
					break;
				}
				const hasBackgroundTask = (b.backgroundTasks ?? []).some(
					(task) =>
						task.kind !== "subagent" ||
						task.subagentStatus === undefined ||
						task.subagentStatus === "running",
				);
				if (st === "working" || hasBackgroundTask) {
					state = "working";
				}
			}
			map.set(wsId, state);
		}
		return map;
	}, [allLinkedWorkspaceIdsForStatus, bindingQueries, terminalSeenAt]);

	const linkedWorkspaceIds = useMemo(() => {
		const set = new Set<string>();
		for (const it of dayPlan?.items ?? []) {
			for (const w of getItemWorkspaces(it)) {
				set.add(w.id);
			}
			for (const g of it.groups ?? []) {
				for (const gw of resolveGroupWorkspaces(g)) {
					set.add(gw.id);
				}
			}
		}
		for (const u of dayPlan?.unplanned ?? []) {
			if (u.workspaceId) set.add(u.workspaceId);
		}
		return set;
	}, [dayPlan, resolveGroupWorkspaces]);

	const activeWorkspacesOnDay = useMemo(() => {
		return allWorkspaces
			.filter((ws) => {
				if (linkedWorkspaceIds.has(ws.id)) return false;
				const ts = ws.lastActivityAt ?? ws.updatedAt?.getTime?.() ?? 0;
				if (!ts) return false;
				const bj = new Date(ts + 8 * 3600 * 1000);
				const wsDate = `${bj.getUTCFullYear()}-${String(bj.getUTCMonth() + 1).padStart(2, "0")}-${String(bj.getUTCDate()).padStart(2, "0")}`;
				return wsDate === date;
			})
			.sort(
				(a, b) =>
					(b.lastActivityAt ?? b.updatedAt.getTime()) -
					(a.lastActivityAt ?? a.updatedAt.getTime()),
			)
			.slice(0, 12);
	}, [allWorkspaces, linkedWorkspaceIds, date]);

	const recentWorkspacesForLink = useMemo(
		() =>
			[...allWorkspaces]
				.sort(
					(a, b) =>
						(b.lastActivityAt ?? b.updatedAt.getTime()) -
						(a.lastActivityAt ?? a.updatedAt.getTime()),
				)
				.slice(0, 30),
		[allWorkspaces],
	);

	const uncarriedCount = useMemo(() => {
		if (!dayPlan || carryOver.items.length === 0) return 0;
		const existing = new Set(
			dayPlan.items.map((it) => it.title.trim().toLowerCase()),
		);
		return carryOver.items.filter(
			(it) => !existing.has(it.title.trim().toLowerCase()),
		).length;
	}, [dayPlan, carryOver]);

	const currentItemsForStats =
		view === "day"
			? (dayPlan?.items ?? [])
			: view === "week"
				? (weekPlan?.items ?? [])
				: (monthPlan?.items ?? []);

	const stats = useMemo(() => {
		const list = currentItemsForStats.filter((it) => it.status !== "dropped");
		const done = list.filter((it) => it.status === "done").length;
		const inProgress = list.filter((it) => it.status === "in_progress").length;
		return { total: list.length, done, inProgress };
	}, [currentItemsForStats]);

	const currentDocUrl =
		view === "day"
			? dayPlan?.syncedDocUrl
			: view === "week"
				? weekPlan?.syncedDocUrl
				: null;

	// Reusable goal list with priority groups, inline edit, multi-workspace binding, and subtasks
	const renderGoalList = (
		items: PlanItem[],
		onUpdateItems: (updater: (prev: PlanItem[]) => PlanItem[]) => void,
		target: { view: "day" | "week" | "month"; key: string },
		compact = false,
		carryFromDate?: string,
	) => {
		const moveItem = (
			draggedId: string,
			dropTarget:
				| { kind: "item"; itemId: string; position: "before" | "after" }
				| { kind: "group"; priority: PlanPriority },
		) => {
			onUpdateItems((prev) => {
				const dragged = prev.find((it) => it.id === draggedId);
				if (!dragged) return prev;
				if (dropTarget.kind === "item" && dropTarget.itemId === draggedId) {
					return prev;
				}
				const rest = prev.filter((it) => it.id !== draggedId);
				if (dropTarget.kind === "group") {
					return [...rest, { ...dragged, priority: dropTarget.priority }];
				}
				const targetIdx = rest.findIndex((it) => it.id === dropTarget.itemId);
				if (targetIdx === -1) return prev;
				const targetItem = rest[targetIdx];
				const updatedDragged: PlanItem = {
					...dragged,
					priority: targetItem ? targetItem.priority : dragged.priority,
				};
				const insertAt =
					dropTarget.position === "before" ? targetIdx : targetIdx + 1;
				return [
					...rest.slice(0, insertAt),
					updatedDragged,
					...rest.slice(insertAt),
				];
			});
		};

		const addNew = () => {
			const title = newTitle.trim();
			if (!title) return;
			if (target.view === "day" && quickRepeat !== "once") {
				const frequency: RecurringFrequency =
					quickRepeat === "weekdays30"
						? "weekdays"
						: quickRepeat === "weekly30"
							? "weekly"
							: "daily";
				void handleCreateRecurring({
					title,
					priority: newPriority,
					frequency,
					days: 30,
					startDate: target.key,
				});
				setNewTitle("");
				setQuickRepeat("once");
				return;
			}
			onUpdateItems((prev) => [
				...prev,
				{
					id: makeId("goal"),
					priority: newPriority,
					title,
					status: "todo",
					source: "手动",
				},
			]);
			setNewTitle("");
		};

		return (
			<div className={cn("flex flex-col", compact ? "gap-2.5" : "gap-4")}>
				{/* Quick add composer */}
				<div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-muted/20 p-1.5">
					<div className="inline-flex shrink-0 items-center rounded-md border border-border/50 bg-background p-0.5 text-xs">
						{(["P0", "P1", "P2"] as const).map((p) => (
							<button
								key={p}
								type="button"
								onClick={() => setNewPriority(p)}
								className={cn(
									"rounded px-2 py-0.5 font-mono text-[11px] font-medium transition-colors",
									newPriority === p
										? PRIORITY_META[p].badgeClass
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								{p}
							</button>
						))}
					</div>
					<input
						type="text"
						value={newTitle}
						onChange={(e) => setNewTitle(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter" && !e.nativeEvent.isComposing) {
								e.preventDefault();
								addNew();
							}
						}}
						placeholder={
							view === "day"
								? "写一条今天的目标，回车添加..."
								: view === "week"
									? "写一条本周关键目标，回车添加..."
									: "写一条本月关键目标，回车添加..."
						}
						className="min-w-[160px] flex-1 bg-transparent px-1 text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
					/>
					{target.view === "day" && (
						<select
							aria-label="重复周期"
							value={quickRepeat}
							onChange={(e) =>
								setQuickRepeat(
									e.target.value as
										| "once"
										| "daily30"
										| "weekdays30"
										| "weekly30",
								)
							}
							className={cn(
								"shrink-0 rounded-md border px-2 py-1 text-[11px] outline-none",
								quickRepeat !== "once"
									? "border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300"
									: "border-border/60 bg-background text-muted-foreground",
							)}
						>
							<option value="once">单次</option>
							<option value="daily30">每天 · 未来30天</option>
							<option value="weekdays30">工作日 · 未来30天</option>
							<option value="weekly30">每周 · 未来30天</option>
						</select>
					)}
					<button
						type="button"
						onClick={addNew}
						disabled={!newTitle.trim() || creatingRec}
						className="inline-flex shrink-0 items-center gap-1 rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-40"
					>
						<Plus className="size-3.5" />
						<span>添加</span>
					</button>
				</div>

				{/* Priority groups */}
				{(["P0", "P1", "P2"] as const).map((prio) => {
					const group = items.filter(
						(it) => it.priority === prio && it.status !== "dropped",
					);
					if (compact && group.length === 0) return null;
					const meta = PRIORITY_META[prio];
					return (
						<section key={prio} className="space-y-1.5">
							<div className="flex items-center gap-2">
								<span
									className={cn(
										"inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[11px] font-medium",
										meta.badgeClass,
									)}
								>
									<span
										className={cn("size-1.5 rounded-full", meta.dotClass)}
									/>
									{meta.label}
								</span>
								<span className="font-mono text-[11px] text-muted-foreground">
									{group.length}
								</span>
							</div>

							{group.length === 0 ? (
								<div
									onDragOver={(e) => {
										if (!draggingItemId) return;
										e.preventDefault();
										e.dataTransfer.dropEffect = "move";
										if (
											dragOverTarget?.kind !== "group" ||
											dragOverTarget.priority !== prio
										) {
											setDragOverTarget({ kind: "group", priority: prio });
										}
									}}
									onDragLeave={() => {
										if (
											dragOverTarget?.kind === "group" &&
											dragOverTarget.priority === prio
										) {
											setDragOverTarget(null);
										}
									}}
									onDrop={(e) => {
										e.preventDefault();
										const draggedId =
											draggingItemId || e.dataTransfer.getData("text/plain");
										if (draggedId) {
											moveItem(draggedId, { kind: "group", priority: prio });
										}
										setDraggingItemId(null);
										setDragOverTarget(null);
									}}
									className={cn(
										"rounded-md border border-dashed px-3 py-2 text-xs transition-colors",
										dragOverTarget?.kind === "group" &&
											dragOverTarget.priority === prio
											? "border-sky-400 bg-sky-500/10 text-sky-700 dark:text-sky-300"
											: "border-border/50 text-muted-foreground/50",
									)}
								>
									{dragOverTarget?.kind === "group" &&
									dragOverTarget.priority === prio
										? `松开以移入 ${prio}`
										: `暂无 ${prio} 目标`}
								</div>
							) : (
								<div className="space-y-1.5">
									{group.map((item) => {
										const isEditing = editingItemId === item.id;
										const isLinking = linkingItemId === item.id;
										const isAddingSub = addingSubtaskForId === item.id;
										const isBeingDragged = draggingItemId === item.id;
										const isDropBefore =
											dragOverTarget?.kind === "item" &&
											dragOverTarget.itemId === item.id &&
											dragOverTarget.position === "before";
										const isDropAfter =
											dragOverTarget?.kind === "item" &&
											dragOverTarget.itemId === item.id &&
											dragOverTarget.position === "after";
										const subs = item.subtasks ?? [];
										const subProg = subtaskProgress(item);
										const linkedWorkspaces = getItemWorkspaces(item);
										const linkedGroups = item.groups ?? [];
										const linkedIdSet = new Set(
											linkedWorkspaces.map((w) => w.id),
										);
										const linkedGroupIdSet = new Set(
											linkedGroups.map((g) => g.id),
										);
										const availableWorkspacesToLink =
											recentWorkspacesForLink.filter(
												(ws) => !linkedIdSet.has(ws.id),
											);
										const availableGroupsToLink = liveFolders.filter(
											(f) => !linkedGroupIdSet.has(f.id),
										);
										const hasAnyLink =
											linkedWorkspaces.length > 0 || linkedGroups.length > 0;

										return (
											<div
												key={item.id}
												draggable={
													!isEditing &&
													!isAddingSub &&
													editingSubForId !== item.id
												}
												onDragStart={(e) => {
													setDraggingItemId(item.id);
													e.dataTransfer.effectAllowed = "move";
													e.dataTransfer.setData("text/plain", item.id);
												}}
												onDragEnd={() => {
													setDraggingItemId(null);
													setDragOverTarget(null);
												}}
												onDragOver={(e) => {
													if (!draggingItemId || draggingItemId === item.id) {
														return;
													}
													e.preventDefault();
													e.dataTransfer.dropEffect = "move";
													const rect = e.currentTarget.getBoundingClientRect();
													const position: "before" | "after" =
														e.clientY < rect.top + rect.height / 2
															? "before"
															: "after";
													if (
														dragOverTarget?.kind !== "item" ||
														dragOverTarget.itemId !== item.id ||
														dragOverTarget.position !== position
													) {
														setDragOverTarget({
															kind: "item",
															itemId: item.id,
															position,
														});
													}
												}}
												onDragLeave={(e) => {
													if (
														!e.currentTarget.contains(
															e.relatedTarget as Node | null,
														) &&
														dragOverTarget?.kind === "item" &&
														dragOverTarget.itemId === item.id
													) {
														setDragOverTarget(null);
													}
												}}
												onDrop={(e) => {
													e.preventDefault();
													const draggedId =
														draggingItemId ||
														e.dataTransfer.getData("text/plain");
													if (draggedId && draggedId !== item.id) {
														const rect =
															e.currentTarget.getBoundingClientRect();
														const position: "before" | "after" =
															e.clientY < rect.top + rect.height / 2
																? "before"
																: "after";
														moveItem(draggedId, {
															kind: "item",
															itemId: item.id,
															position,
														});
													}
													setDraggingItemId(null);
													setDragOverTarget(null);
												}}
												className={cn(
													"group rounded-lg border border-border/60 bg-muted/15 px-3 py-2 transition-all hover:border-border",
													isBeingDragged && "opacity-45",
													isDropBefore && "border-t-2 border-t-sky-400",
													isDropAfter && "border-b-2 border-b-sky-400",
												)}
											>
												<div className="flex items-start gap-2">
													<span
														title="拖拽调整顺序或切换优先级分组"
														className="mt-0.5 -ml-1 shrink-0 cursor-grab text-muted-foreground/35 transition-colors hover:text-muted-foreground active:cursor-grabbing group-hover:text-muted-foreground/70"
													>
														<GripVertical className="size-3.5" />
													</span>
													<button
														type="button"
														title="点击切换状态（待办 → 进行中 → 已完成）"
														onClick={() =>
															onUpdateItems((prev) =>
																prev.map((x) =>
																	x.id === item.id
																		? { ...x, status: nextStatus(x.status) }
																		: x,
																),
															)
														}
														className="mt-0.5 shrink-0 text-muted-foreground transition-colors hover:text-foreground"
													>
														{item.status === "done" ? (
															<CheckCircle2 className="size-4 text-emerald-500" />
														) : item.status === "in_progress" ? (
															<Clock className="size-4 text-amber-700 dark:text-amber-400" />
														) : (
															<Circle className="size-4" />
														)}
													</button>

													<div className="min-w-0 flex-1">
														{isEditing ? (
															<div className="space-y-1.5">
																<input
																	type="text"
																	value={editingTitle}
																	onChange={(e) =>
																		setEditingTitle(e.target.value)
																	}
																	onKeyDown={(e) => {
																		if (e.key === "Enter") {
																			onUpdateItems((prev) =>
																				prev.map((x) =>
																					x.id === item.id
																						? {
																								...x,
																								title:
																									editingTitle.trim() ||
																									x.title,
																								notes: editingNotes.trim(),
																							}
																						: x,
																				),
																			);
																			setEditingItemId(null);
																		} else if (e.key === "Escape") {
																			setEditingItemId(null);
																		}
																	}}
																	className="w-full rounded border border-border bg-background px-2 py-1 text-sm text-foreground outline-none"
																/>
																<input
																	type="text"
																	value={editingNotes}
																	onChange={(e) =>
																		setEditingNotes(e.target.value)
																	}
																	placeholder="补充备注（可选）..."
																	className="w-full rounded border border-border/60 bg-background px-2 py-1 text-xs text-muted-foreground outline-none"
																/>
																<div className="flex items-center gap-1.5">
																	<button
																		type="button"
																		onClick={() => {
																			onUpdateItems((prev) =>
																				prev.map((x) =>
																					x.id === item.id
																						? {
																								...x,
																								title:
																									editingTitle.trim() ||
																									x.title,
																								notes: editingNotes.trim(),
																							}
																						: x,
																				),
																			);
																			setEditingItemId(null);
																		}}
																		className="rounded bg-foreground px-2 py-0.5 text-[11px] text-background"
																	>
																		保存
																	</button>
																	<button
																		type="button"
																		onClick={() => setEditingItemId(null)}
																		className="rounded px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
																	>
																		取消
																	</button>
																</div>
															</div>
														) : (
															<div
																onDoubleClick={() => {
																	setEditingItemId(item.id);
																	setEditingTitle(item.title);
																	setEditingNotes(item.notes ?? "");
																}}
																className="cursor-text"
															>
																<div className="flex items-center gap-2">
																	<span
																		className={cn(
																			"text-sm leading-snug",
																			item.status === "done"
																				? "text-muted-foreground line-through"
																				: "text-foreground",
																		)}
																	>
																		{item.title}
																	</span>
																	{subProg.total > 0 && (
																		<span className="shrink-0 rounded bg-muted/70 px-1.5 py-0.25 font-mono text-[10px] text-muted-foreground">
																			{subProg.done}/{subProg.total}
																		</span>
																	)}
																</div>
																{item.notes && (
																	<div className="mt-0.5 text-xs text-muted-foreground">
																		{item.notes}
																	</div>
																)}
																{target.view === "day" &&
																	insights.activity.goals[item.id] && (
																		<GoalActivity
																			sessions={
																				insights.activity.goals[item.id] ?? []
																			}
																			isToday={target.key === today}
																		/>
																	)}
															</div>
														)}

														{/* Subtasks list */}
														{(subs.length > 0 || isAddingSub) && (
															<div className="mt-2 space-y-1 border-l border-border/60 pl-2.5">
																{subs.map((sub) => (
																	<div
																		key={sub.id}
																		className="group/sub flex items-center gap-1.5 text-xs"
																	>
																		<button
																			type="button"
																			onClick={() =>
																				onUpdateItems((prev) =>
																					prev.map((x) =>
																						x.id === item.id
																							? {
																									...x,
																									subtasks: (
																										x.subtasks ?? []
																									).map((s) =>
																										s.id === sub.id
																											? { ...s, done: !s.done }
																											: s,
																									),
																								}
																							: x,
																					),
																				)
																			}
																			className="shrink-0 text-muted-foreground hover:text-foreground"
																		>
																			{sub.done ? (
																				<CheckCircle2 className="size-3.5 text-emerald-500" />
																			) : (
																				<Circle className="size-3.5" />
																			)}
																		</button>
																		<EditableSubtaskTitle
																			title={sub.title}
																			className={cn(
																				"leading-snug",
																				sub.done
																					? "text-muted-foreground line-through"
																					: "text-foreground/90",
																			)}
																			onEditingChange={(on) =>
																				setEditingSubForId(on ? item.id : null)
																			}
																			onSave={(title) =>
																				onUpdateItems((prev) =>
																					prev.map((x) =>
																						x.id === item.id
																							? {
																									...x,
																									subtasks: (
																										x.subtasks ?? []
																									).map((s) =>
																										s.id === sub.id
																											? { ...s, title }
																											: s,
																									),
																								}
																							: x,
																					),
																				)
																			}
																		/>
																		<button
																			type="button"
																			aria-label="删除子目标"
																			onClick={() =>
																				onUpdateItems((prev) =>
																					prev.map((x) =>
																						x.id === item.id
																							? {
																									...x,
																									subtasks: (
																										x.subtasks ?? []
																									).filter(
																										(s) => s.id !== sub.id,
																									),
																								}
																							: x,
																					),
																				)
																			}
																			className="opacity-0 text-muted-foreground transition-opacity hover:text-destructive group-hover/sub:opacity-100"
																		>
																			<Trash2 className="size-3" />
																		</button>
																	</div>
																))}

																{isAddingSub && (
																	<div className="flex items-center gap-1.5 pt-0.5">
																		<input
																			type="text"
																			autoFocus
																			value={subtaskDraft}
																			onChange={(e) =>
																				setSubtaskDraft(e.target.value)
																			}
																			onKeyDown={(e) => {
																				if (
																					e.key === "Enter" &&
																					!e.nativeEvent.isComposing
																				) {
																					e.preventDefault();
																					const t = subtaskDraft.trim();
																					if (!t) return;
																					onUpdateItems((prev) =>
																						prev.map((x) =>
																							x.id === item.id
																								? {
																										...x,
																										subtasks: [
																											...(x.subtasks ?? []),
																											{
																												id: makeId("sub"),
																												title: t,
																												done: false,
																											},
																										],
																									}
																								: x,
																						),
																					);
																					setSubtaskDraft("");
																				} else if (e.key === "Escape") {
																					setAddingSubtaskForId(null);
																					setSubtaskDraft("");
																				}
																			}}
																			placeholder="输入子目标，回车连续添加，Esc 结束..."
																			className="min-w-0 flex-1 rounded border border-border/60 bg-background px-2 py-0.5 text-xs text-foreground outline-none focus:border-ring"
																		/>
																		<button
																			type="button"
																			onClick={() => {
																				setAddingSubtaskForId(null);
																				setSubtaskDraft("");
																			}}
																			className="text-[11px] text-muted-foreground hover:text-foreground"
																		>
																			完成
																		</button>
																	</div>
																)}
															</div>
														)}

														{/* Action bar & linked groups / workspaces */}
														<div className="mt-1.5 flex flex-wrap items-center gap-1.5">
															{linkedGroups.map((grp) => {
																const liveGroupName = resolveGroupName(grp);
																const groupWorkspaces =
																	resolveGroupWorkspaces(grp);
																const hasWorking = groupWorkspaces.some(
																	(gw) =>
																		workspaceActivityById.get(gw.id) ===
																		"working",
																);
																const hasPermission = groupWorkspaces.some(
																	(gw) =>
																		workspaceActivityById.get(gw.id) ===
																		"permission",
																);
																const gKey = `${item.id}::${grp.id}`;
																const isGroupExpanded =
																	expandedGroupKey === gKey;
																return (
																	<span
																		key={grp.id}
																		title={`分组：${liveGroupName}（含 ${groupWorkspaces.length} 个工作区）`}
																		className={cn(
																			"inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] transition-all",
																			hasWorking
																				? "border-emerald-400/60 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.22)]"
																				: hasPermission
																					? "border-amber-400/60 bg-amber-500/20 text-amber-800 dark:text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.2)]"
																					: "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300",
																		)}
																	>
																		<button
																			type="button"
																			onClick={() =>
																				setExpandedGroupKey(
																					isGroupExpanded ? null : gKey,
																				)
																			}
																			className="inline-flex items-center gap-1.5 hover:underline"
																		>
																			{hasWorking || hasPermission ? (
																				<span className="relative flex size-2 shrink-0">
																					<span
																						className={cn(
																							"absolute inline-flex h-full w-full animate-ping rounded-full opacity-75",
																							hasWorking
																								? "bg-emerald-400"
																								: "bg-amber-400",
																						)}
																					/>
																					<span
																						className={cn(
																							"relative inline-flex size-2 rounded-full",
																							hasWorking
																								? "bg-emerald-400"
																								: "bg-amber-400",
																						)}
																					/>
																				</span>
																			) : (
																				<Folder className="size-3 shrink-0" />
																			)}
																			<span className="max-w-[180px] truncate">
																				{liveGroupName}
																			</span>
																			<span className="font-mono text-[10px] opacity-80">
																				({groupWorkspaces.length})
																			</span>
																			{hasWorking && (
																				<SpinningIcon
																					icon={Loader2}
																					className="size-2.5 shrink-0 animate-spin text-emerald-700 dark:text-emerald-300"
																				/>
																			)}
																		</button>
																		<button
																			type="button"
																			title="解除此分组关联"
																			onClick={() =>
																				onUpdateItems((prev) =>
																					prev.map((x) =>
																						x.id === item.id
																							? {
																									...x,
																									groups: (
																										x.groups ?? []
																									).filter(
																										(g) => g.id !== grp.id,
																									),
																								}
																							: x,
																					),
																				)
																			}
																			className="ml-0.5 opacity-70 hover:opacity-100"
																		>
																			<Unlink className="size-2.5" />
																		</button>
																	</span>
																);
															})}
															{linkedWorkspaces.map((ws) => {
																const liveName = resolveWorkspaceName(
																	ws.id,
																	ws.name,
																);
																const activity =
																	workspaceActivityById.get(ws.id) ?? "idle";
																const isWorking = activity === "working";
																const isPermission = activity === "permission";
																return (
																	<span
																		key={ws.id}
																		title={
																			isWorking
																				? `${liveName} · Agent 运行中`
																				: isPermission
																					? `${liveName} · 等待确认`
																					: liveName
																		}
																		className={cn(
																			"inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] transition-all",
																			isWorking
																				? "border-emerald-400/60 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.22)]"
																				: isPermission
																					? "border-amber-400/60 bg-amber-500/20 text-amber-800 dark:text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.2)]"
																					: "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300",
																		)}
																	>
																		<button
																			type="button"
																			onClick={() => handleOpenWorkspace(ws.id)}
																			className="inline-flex items-center gap-1.5 hover:underline"
																		>
																			{isWorking || isPermission ? (
																				<span className="relative flex size-2 shrink-0">
																					<span
																						className={cn(
																							"absolute inline-flex h-full w-full animate-ping rounded-full opacity-75",
																							isWorking
																								? "bg-emerald-400"
																								: "bg-amber-400",
																						)}
																					/>
																					<span
																						className={cn(
																							"relative inline-flex size-2 rounded-full",
																							isWorking
																								? "bg-emerald-400"
																								: "bg-amber-400",
																						)}
																					/>
																				</span>
																			) : (
																				<Link2 className="size-3 shrink-0" />
																			)}
																			<span className="max-w-[180px] truncate">
																				{liveName}
																			</span>
																			{isWorking && (
																				<SpinningIcon
																					icon={Loader2}
																					className="size-2.5 shrink-0 animate-spin text-emerald-700 dark:text-emerald-300"
																				/>
																			)}
																		</button>
																		<button
																			type="button"
																			title="解除此工作区关联"
																			onClick={() => {
																				onUpdateItems((prev) =>
																					prev.map((x) => {
																						if (x.id !== item.id) return x;
																						const nextWs = getItemWorkspaces(
																							x,
																						).filter((w) => w.id !== ws.id);
																						return withItemWorkspaces(
																							x,
																							nextWs,
																						);
																					}),
																				);
																				postLink(
																					"unlink-workspace",
																					target,
																					item.id,
																					ws,
																				);
																			}}
																			className="ml-0.5 opacity-70 hover:opacity-100"
																		>
																			<Unlink className="size-2.5" />
																		</button>
																	</span>
																);
															})}
															<button
																type="button"
																title="新建工作区去执行（创建后自动绑定到此目标）"
																onClick={() =>
																	handleLaunchWorkspaceForItem(item, target)
																}
																className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background/70 px-2 py-0.5 text-[11px] text-foreground/85 transition-colors hover:bg-fill-hover"
															>
																<Play className="size-2.5 fill-current" />
																<span>
																	{hasAnyLink ? "+ 新建执行" : "去执行"}
																</span>
															</button>
															<button
																type="button"
																onClick={() =>
																	setLinkingItemId(isLinking ? null : item.id)
																}
																className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
															>
																<Link2 className="size-3" />
																<span>
																	{hasAnyLink ? "+ 关联" : "关联工作区/分组"}
																</span>
															</button>
															<button
																type="button"
																onClick={() => {
																	setAddingSubtaskForId(
																		isAddingSub ? null : item.id,
																	);
																	setSubtaskDraft("");
																}}
																className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
															>
																<ListTree className="size-3" />
																<span>+ 子目标</span>
															</button>
															{carryFromDate && (
																<button
																	type="button"
																	title="将此目标（含子目标与工作区关联）平移到明天的计划中；若今天已完成则明天重置为待办"
																	onClick={() => {
																		if (item.status === "todo") {
																			onUpdateItems((prev) =>
																				prev.map((x) =>
																					x.id === item.id
																						? { ...x, status: "in_progress" }
																						: x,
																				),
																			);
																		}
																		void handleCarryItemToNextDay(
																			carryFromDate,
																			item,
																		);
																	}}
																	className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-amber-700/90 dark:text-amber-400/90 transition-colors hover:bg-amber-500/15 hover:text-amber-700 dark:hover:text-amber-300"
																>
																	<ArrowRight className="size-3" />
																	<span>明天继续</span>
																</button>
															)}
															{item.source && item.source !== "手动" && (
																<span className="text-[10px] text-muted-foreground/70">
																	· {item.source}
																</span>
															)}
														</div>

														{/* Expanded workspaces inside a bound group */}
														{linkedGroups.map((grp) => {
															const gKey = `${item.id}::${grp.id}`;
															if (expandedGroupKey !== gKey) return null;
															const groupWorkspaces =
																resolveGroupWorkspaces(grp);
															return (
																<div
																	key={`exp-${grp.id}`}
																	className="mt-2 space-y-1 rounded-md border border-border/60 bg-background/70 p-2"
																>
																	<div className="flex items-center justify-between text-[10px] text-muted-foreground">
																		<span className="inline-flex items-center gap-1">
																			<Folder className="size-3" />
																			分组「{resolveGroupName(grp)}」内的工作区
																		</span>
																		<button
																			type="button"
																			onClick={() => setExpandedGroupKey(null)}
																			className="hover:text-foreground"
																		>
																			收起
																		</button>
																	</div>
																	{groupWorkspaces.length === 0 ? (
																		<div className="text-[11px] text-muted-foreground/70">
																			该分组下暂无工作区
																		</div>
																	) : (
																		<div className="flex flex-wrap gap-1">
																			{groupWorkspaces.map((gw) => {
																				const act =
																					workspaceActivityById.get(gw.id) ??
																					"idle";
																				const isWorking = act === "working";
																				const isPerm = act === "permission";
																				return (
																					<button
																						key={gw.id}
																						type="button"
																						onClick={() =>
																							handleOpenWorkspace(gw.id)
																						}
																						className={cn(
																							"inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] transition-colors hover:underline",
																							isWorking
																								? "border-emerald-400/60 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
																								: isPerm
																									? "border-amber-400/60 bg-amber-500/20 text-amber-800 dark:text-amber-200"
																									: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
																						)}
																					>
																						{(isWorking || isPerm) && (
																							<span className="relative flex size-1.5 shrink-0">
																								<span
																									className={cn(
																										"absolute inline-flex h-full w-full animate-ping rounded-full opacity-75",
																										isWorking
																											? "bg-emerald-400"
																											: "bg-amber-400",
																									)}
																								/>
																								<span
																									className={cn(
																										"relative inline-flex size-1.5 rounded-full",
																										isWorking
																											? "bg-emerald-400"
																											: "bg-amber-400",
																									)}
																								/>
																							</span>
																						)}
																						<span className="max-w-[200px] truncate">
																							{gw.name}
																						</span>
																						{isWorking && (
																							<SpinningIcon
																								icon={Loader2}
																								className="size-2.5 animate-spin text-emerald-700 dark:text-emerald-300"
																							/>
																						)}
																					</button>
																				);
																			})}
																		</div>
																	)}
																</div>
															);
														})}

														{isLinking && (
															<div className="mt-2 max-h-52 overflow-y-auto rounded-md border border-border bg-popover p-1">
																{availableGroupsToLink.length > 0 && (
																	<div className="mb-1">
																		<div className="px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
																			分组（自动包含组内全部工作区）
																		</div>
																		{availableGroupsToLink.map((folder) => (
																			<button
																				key={folder.id}
																				type="button"
																				onClick={() => {
																					onUpdateItems((prev) =>
																						prev.map((x) => {
																							if (x.id !== item.id) return x;
																							const nextGroups: PlanGroupLink[] =
																								[
																									...(x.groups ?? []),
																									{
																										id: folder.id,
																										name: folder.name,
																										tag: folder.tag,
																										projectId: folder.projectId,
																									},
																								];
																							return {
																								...x,
																								groups: nextGroups,
																								status:
																									x.status === "todo"
																										? "in_progress"
																										: x.status,
																							};
																						}),
																					);
																					setLinkingItemId(null);
																				}}
																				className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-xs text-foreground/90 hover:bg-fill-hover"
																			>
																				<span className="inline-flex min-w-0 items-center gap-1.5">
																					<Folder className="size-3 shrink-0 text-sky-700 dark:text-sky-400" />
																					<span className="truncate">
																						{folder.name}
																					</span>
																				</span>
																				<span className="shrink-0 font-mono text-[10px] text-muted-foreground">
																					{folder.projectName
																						? `${folder.projectName} · `
																						: ""}
																					{folder.workspaceIds.length}
																				</span>
																			</button>
																		))}
																	</div>
																)}
																<div className="px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
																	单个工作区
																</div>
																{availableWorkspacesToLink.length === 0 ? (
																	<div className="px-2 py-1 text-xs text-muted-foreground">
																		暂无更多可关联工作区
																	</div>
																) : (
																	availableWorkspacesToLink.map((ws) => (
																		<button
																			key={ws.id}
																			type="button"
																			onClick={() => {
																				onUpdateItems((prev) =>
																					prev.map((x) => {
																						if (x.id !== item.id) return x;
																						const nextWs = [
																							...getItemWorkspaces(x),
																							{
																								id: ws.id,
																								name: ws.name || ws.branch,
																							},
																						];
																						return {
																							...withItemWorkspaces(x, nextWs),
																							status:
																								x.status === "todo"
																									? "in_progress"
																									: x.status,
																						};
																					}),
																				);
																				postLink(
																					"link-workspace",
																					target,
																					item.id,
																					{
																						id: ws.id,
																						name: ws.name || ws.branch,
																					},
																				);
																				setLinkingItemId(null);
																			}}
																			className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs text-foreground/90 hover:bg-fill-hover"
																		>
																			<span className="truncate">
																				{ws.name || ws.branch}
																			</span>
																		</button>
																	))
																)}
															</div>
														)}
													</div>

													{/* Hover actions */}
													<div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
														{target.view === "day" && !item.recurringId && (
															<select
																aria-label="设为周期任务"
																value=""
																onChange={(e) => {
																	const frequency = e.target
																		.value as RecurringFrequency;
																	if (!frequency) return;
																	void handleMakeRecurring(
																		item,
																		target.key,
																		frequency,
																	).then((marked) => {
																		if (!marked) return;
																		onUpdateItems((prev) =>
																			prev.map((x) =>
																				x.id === item.id
																					? { ...x, ...marked }
																					: x,
																			),
																		);
																	});
																}}
																className="rounded border border-border/60 bg-background px-1 py-0.5 text-[10px] text-muted-foreground"
															>
																<option value="">设为周期</option>
																{RECURRING_OPTIONS.map((option) => (
																	<option
																		key={option.value}
																		value={option.value}
																	>
																		{option.label} · {RECURRING_DAYS} 天
																	</option>
																))}
															</select>
														)}
														<select
															aria-label="修改优先级"
															value={item.priority}
															onChange={(e) => {
																const nextP = e.target.value as PlanPriority;
																onUpdateItems((prev) =>
																	prev.map((x) =>
																		x.id === item.id
																			? { ...x, priority: nextP }
																			: x,
																	),
																);
															}}
															className="rounded border border-border/60 bg-background px-1 py-0.5 font-mono text-[10px] text-muted-foreground"
														>
															<option value="P0">P0</option>
															<option value="P1">P1</option>
															<option value="P2">P2</option>
														</select>
														<button
															type="button"
															aria-label="删除"
															onClick={() =>
																onUpdateItems((prev) =>
																	prev.filter((x) => x.id !== item.id),
																)
															}
															className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-fill-hover hover:text-destructive"
														>
															<Trash2 className="size-3.5" />
														</button>
													</div>
												</div>
											</div>
										);
									})}
								</div>
							)}
						</section>
					);
				})}
			</div>
		);
	};

	return (
		<div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-background">
			{/* Top Header */}
			<header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 px-5 py-3">
				<div className="flex items-center gap-3">
					<div className="inline-flex items-center rounded-md border border-border/60 bg-muted/40 p-0.5 text-xs">
						{(
							[
								{ id: "day", label: "日计划" },
								{ id: "week", label: "周看板" },
								{ id: "month", label: "月视图" },
							] as const
						).map((tab) => (
							<button
								key={tab.id}
								type="button"
								onClick={() => setView(tab.id)}
								className={cn(
									"rounded px-2.5 py-1 font-medium transition-colors",
									view === tab.id
										? "bg-background text-foreground shadow-xs"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								{tab.label}
							</button>
						))}
					</div>

					<div className="flex items-center gap-1">
						<button
							type="button"
							aria-label="上一个周期"
							onClick={() => {
								if (view === "day") setDate((d) => shiftDate(d, -1));
								else if (view === "week")
									setWeekKey((w) => shiftWeekKey(w, -1));
								else setMonthKey((m) => shiftMonthKey(m, -1));
							}}
							className="flex size-7 items-center justify-center rounded-md border border-border/50 text-muted-foreground hover:bg-fill-hover hover:text-foreground"
						>
							<ChevronLeft className="size-4" />
						</button>
						<div className="flex min-w-[156px] items-center justify-center gap-1.5 px-2 font-mono text-xs font-medium text-foreground">
							<Calendar className="size-3.5 text-muted-foreground" />
							{view === "day"
								? formatDayLabel(date)
								: view === "week"
									? weekPlan
										? `${weekKey} · ${weekPlan.startDate.slice(5)}~${weekPlan.endDate.slice(5)}`
										: weekKey
									: formatMonthLabel(monthKey)}
						</div>
						<button
							type="button"
							aria-label="下一个周期"
							onClick={() => {
								if (view === "day") setDate((d) => shiftDate(d, 1));
								else if (view === "week") setWeekKey((w) => shiftWeekKey(w, 1));
								else setMonthKey((m) => shiftMonthKey(m, 1));
							}}
							className="flex size-7 items-center justify-center rounded-md border border-border/50 text-muted-foreground hover:bg-fill-hover hover:text-foreground"
						>
							<ChevronRight className="size-4" />
						</button>
						<button
							type="button"
							onClick={() => {
								const t = todayBeijing();
								if (view === "day") setDate(t);
								else if (view === "week") setWeekKey(getIsoWeekKey(t));
								else setMonthKey(t.slice(0, 7));
							}}
							className="ml-1 rounded-md border border-border/50 px-2 py-1 text-xs text-muted-foreground hover:bg-fill-hover hover:text-foreground"
						>
							{view === "day" ? "今天" : view === "week" ? "本周" : "本月"}
						</button>
					</div>

					<span className="text-xs text-muted-foreground">
						{saving
							? "保存中..."
							: `${stats.done}/${stats.total} 已完成${stats.inProgress > 0 ? ` · ${stats.inProgress} 进行中` : ""}`}
					</span>
				</div>

				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => setRecurringOpen((v) => !v)}
						className={cn(
							"inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors",
							recurringOpen
								? "border-sky-500/50 bg-sky-500/15 text-sky-700 dark:text-sky-300"
								: "border-border/60 bg-muted/30 text-foreground hover:bg-fill-hover",
						)}
					>
						<Repeat className="size-3.5" />
						<span>周期任务</span>
						{recurringRules.length > 0 && (
							<span className="rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">
								{recurringRules.length}
							</span>
						)}
					</button>
					{view !== "month" && (
						<>
							<button
								type="button"
								disabled={syncingCol !== null}
								onClick={() => void handleSyncLark("plan")}
								className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/30 px-2.5 py-1.5 text-xs text-foreground transition-colors hover:bg-fill-hover disabled:opacity-50"
							>
								{syncingCol === "plan" ? (
									<SpinningIcon
										icon={Loader2}
										className="size-3.5 animate-spin"
									/>
								) : (
									<UploadCloud className="size-3.5" />
								)}
								<span>同步计划到飞书</span>
							</button>
							<button
								type="button"
								disabled={syncingCol !== null}
								onClick={() => void handleSyncLark("review")}
								className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/30 px-2.5 py-1.5 text-xs text-foreground transition-colors hover:bg-fill-hover disabled:opacity-50"
							>
								{syncingCol === "review" ? (
									<SpinningIcon
										icon={Loader2}
										className="size-3.5 animate-spin"
									/>
								) : (
									<UploadCloud className="size-3.5" />
								)}
								<span>同步复盘到飞书</span>
							</button>
						</>
					)}
					{currentDocUrl && (
						<a
							href={currentDocUrl}
							target="_blank"
							rel="noreferrer"
							title="打开飞书计划文档"
							className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-muted-foreground hover:bg-fill-hover hover:text-foreground"
						>
							<ExternalLink className="size-3.5" />
						</a>
					)}
					<button
						type="button"
						aria-label="刷新"
						onClick={() => {
							if (view === "day") void fetchDay(date);
							else if (view === "week") void fetchWeek(weekKey);
							else void fetchMonth(monthKey);
						}}
						className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-fill-hover hover:text-foreground"
					>
						<SpinningIcon
							icon={RefreshCw}
							className={cn("size-3.5", loading && "animate-spin")}
						/>
					</button>
				</div>
			</header>

			{/* Collapsible Recurring Tasks Manager */}
			{recurringOpen && (
				<div className="shrink-0 border-b border-border/60 bg-muted/15 px-5 py-3">
					<div className="mb-2.5 flex items-center justify-between">
						<div className="flex items-center gap-2 text-xs font-semibold text-foreground">
							<Repeat className="size-3.5 text-sky-700 dark:text-sky-400" />
							<span>周期性任务管理（自动铺入未来每一天）</span>
						</div>
						<button
							type="button"
							onClick={() => setRecurringOpen(false)}
							className="text-muted-foreground hover:text-foreground"
						>
							<X className="size-3.5" />
						</button>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<select
							aria-label="周期任务优先级"
							value={recPriority}
							onChange={(e) => setRecPriority(e.target.value as PlanPriority)}
							className="rounded-md border border-border/60 bg-background px-2 py-1 font-mono text-xs text-foreground"
						>
							<option value="P0">P0</option>
							<option value="P1">P1</option>
							<option value="P2">P2</option>
						</select>
						<input
							type="text"
							value={recTitle}
							onChange={(e) => setRecTitle(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter" && !e.nativeEvent.isComposing) {
									e.preventDefault();
									void handleCreateRecurring({
										title: recTitle,
										priority: recPriority,
										frequency: recFreq,
										days: recDays,
										startDate: date,
									}).then(() => setRecTitle(""));
								}
							}}
							placeholder="例如：20:00 每日进展整理五栏日报 / 巡检数据 Pipeline..."
							className="min-w-[220px] flex-1 rounded-md border border-border/60 bg-background px-2.5 py-1 text-xs text-foreground outline-none focus:border-ring"
						/>
						<select
							aria-label="重复频率"
							value={recFreq}
							onChange={(e) => setRecFreq(e.target.value as RecurringFrequency)}
							className="rounded-md border border-border/60 bg-background px-2 py-1 text-xs text-foreground"
						>
							<option value="daily">每天</option>
							<option value="weekdays">仅工作日 (周一~周五)</option>
							<option value="weekly">每周同日</option>
						</select>
						<select
							aria-label="持续天数"
							value={recDays}
							onChange={(e) => setRecDays(Number(e.target.value))}
							className="rounded-md border border-border/60 bg-background px-2 py-1 text-xs text-foreground"
						>
							<option value={7}>未来 7 天</option>
							<option value={14}>未来 14 天</option>
							<option value={30}>未来 30 天</option>
							<option value={60}>未来 60 天</option>
							<option value={90}>未来 90 天</option>
						</select>
						<button
							type="button"
							disabled={!recTitle.trim() || creatingRec}
							onClick={() =>
								void handleCreateRecurring({
									title: recTitle,
									priority: recPriority,
									frequency: recFreq,
									days: recDays,
									startDate: date,
								}).then(() => setRecTitle(""))
							}
							className="inline-flex items-center gap-1 rounded-md bg-foreground px-3 py-1 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-40"
						>
							{creatingRec ? (
								<SpinningIcon icon={Loader2} className="size-3 animate-spin" />
							) : (
								<Plus className="size-3" />
							)}
							<span>生成周期任务</span>
						</button>
					</div>

					{recurringRules.length > 0 && (
						<div className="mt-2.5 flex flex-wrap gap-1.5">
							{recurringRules.map((rule) => (
								<div
									key={rule.id}
									className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-background/80 px-2 py-1 text-[11px]"
								>
									<span
										className={cn(
											"rounded px-1 py-0.2 font-mono text-[9px]",
											PRIORITY_META[rule.priority].badgeClass,
										)}
									>
										{rule.priority}
									</span>
									<span className="max-w-[200px] truncate text-foreground">
										{rule.title}
									</span>
									<span className="font-mono text-[10px] text-muted-foreground">
										{rule.frequency === "weekdays"
											? "工作日"
											: rule.frequency === "weekly"
												? "每周"
												: "每天"}{" "}
										· {rule.startDate.slice(5)}~{rule.endDate.slice(5)}
									</span>
									<button
										type="button"
										title="停止此周期任务并清理未来未完成实例（保留历史已完成）"
										onClick={() => void handleDeleteRecurring(rule)}
										className="ml-0.5 text-muted-foreground hover:text-destructive"
									>
										<Trash2 className="size-3" />
									</button>
								</div>
							))}
						</div>
					)}
				</div>
			)}

			{/* Optional Lark sync conflict banner */}
			{syncConflict && (
				<div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-5 py-2 text-xs">
					<div className="min-w-0 flex-1 text-amber-800 dark:text-amber-200">
						飞书文档对应「{syncConflict.col === "plan" ? "计划" : "复盘"}
						」格已有内容，请选择写入方式：
						<span className="ml-1 text-muted-foreground">
							{syncConflict.current.slice(0, 80)}
							{syncConflict.current.length > 80 ? "..." : ""}
						</span>
					</div>
					<div className="flex shrink-0 items-center gap-1.5">
						<button
							type="button"
							onClick={() => void handleSyncLark(syncConflict.col, "append")}
							className="rounded bg-amber-500/20 px-2 py-1 text-amber-800 dark:text-amber-200 hover:bg-amber-500/30"
						>
							追加在后面
						</button>
						<button
							type="button"
							onClick={() => void handleSyncLark(syncConflict.col, "replace")}
							className="rounded bg-red-500/20 px-2 py-1 text-red-800 dark:text-red-200 hover:bg-red-500/30"
						>
							整格覆盖
						</button>
						<button
							type="button"
							onClick={() => setSyncConflict(null)}
							className="rounded px-2 py-1 text-muted-foreground hover:text-foreground"
						>
							取消
						</button>
					</div>
				</div>
			)}

			{error && (
				<div className="border-b border-red-500/30 bg-red-500/10 px-5 py-2 text-xs text-red-700 dark:text-red-300">
					{error}
				</div>
			)}

			{/* Body by View Mode */}
			{view === "week" && weekPlan ? (
				<WeekBoardView
					weekPlan={weekPlan}
					dailySummaries={dailySummaries}
					onPersistWeek={persistWeek}
					onPersistDayRecord={persistDayFromWeekBoard}
					onCarryToNextDay={(fromDate, item) =>
						void handleCarryItemToNextDay(fromDate, item)
					}
					onOpenDay={(targetDate) => {
						setDate(targetDate);
						setView("day");
					}}
					onOpenWorkspace={handleOpenWorkspace}
					resolveWorkspaceName={resolveWorkspaceName}
					workspaceActivityById={workspaceActivityById}
					onLaunchNewWorkspaceForDayItem={(dayDate, item) =>
						handleLaunchWorkspaceForItem(item, { view: "day", key: dayDate })
					}
					onGenerateWeekReview={handleGenerateWeekReview}
					renderGoalList={(items, onChange) =>
						renderGoalList(
							items,
							onChange,
							{ view: "week", key: weekPlan.weekKey },
							true,
						)
					}
				/>
			) : view === "month" && monthPlan ? (
				<MonthCalendarView
					monthPlan={monthPlan}
					days={monthDays}
					onPersistMonth={persistMonth}
					onOpenDay={(targetDate) => {
						setDate(targetDate);
						setView("day");
					}}
					onOpenWeek={(targetWeek) => {
						setWeekKey(targetWeek);
						setView("week");
					}}
					renderGoalList={(items, onChange) =>
						renderGoalList(
							items,
							onChange,
							{ view: "month", key: monthPlan.month },
							true,
						)
					}
				/>
			) : dayPlan ? (
				<div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-border/60 overflow-y-auto lg:grid-cols-12 lg:divide-x lg:divide-y-0">
					{/* Left Column: Daily Goals */}
					<div className="flex flex-col gap-4 overflow-y-auto p-5 lg:col-span-7">
						{uncarriedCount > 0 && (
							<div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-xs">
								<span className="text-foreground/90">
									上一工作日（{carryOver.fromDate}）有 <b>{uncarriedCount}</b>{" "}
									条未完成或明日待办
								</span>
								<button
									type="button"
									onClick={handleCarryOver}
									className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-500/20 px-2.5 py-1 font-medium text-amber-700 dark:text-amber-300 transition-colors hover:bg-amber-500/30"
								>
									<span>一键顺延到今天</span>
									<ArrowRight className="size-3" />
								</button>
							</div>
						)}

						{dayPlan.date === today && insights.longRunning.length > 0 && (
							<div className="flex items-center justify-between gap-3 rounded-lg border border-sky-500/30 bg-sky-500/8 px-3.5 py-2.5 text-xs">
								<span className="text-foreground/90">
									<b>{insights.longRunning.length}</b> 个目标已经连着排了 3
									天以上，更像要做几周的项目。收进本周核心目标？
								</span>
								<button
									type="button"
									onClick={() =>
										void postDayAction(
											{
												action: "promote-to-week",
												itemIds: insights.longRunning,
											},
											"已收进本周核心目标",
										)
									}
									className="inline-flex shrink-0 items-center gap-1 rounded-md bg-sky-500/20 px-2.5 py-1 font-medium text-sky-700 dark:text-sky-300 transition-colors hover:bg-sky-500/30"
								>
									<span>收进本周</span>
									<ArrowRight className="size-3" />
								</button>
							</div>
						)}

						{dayPlan.date === today && (
							<WeekGoalPicker
								projects={insights.projects}
								activity={insights.activity.goals}
								todayItems={dayPlan.items}
								onPick={(project) =>
									void postDayAction(
										{ action: "pick-today", itemId: project.id },
										`「${project.title}」加到了今天`,
									)
								}
							/>
						)}

						{renderGoalList(
							dayPlan.items,
							(updater) =>
								persistDay({ ...dayPlan, items: updater(dayPlan.items) }, true),
							{ view: "day", key: dayPlan.date },
							false,
							dayPlan.date,
						)}
					</div>

					{/* Right Column: Review + Tomorrow + Active Workspaces */}
					<div className="flex flex-col gap-5 overflow-y-auto p-5 lg:col-span-5">
						<section className="space-y-2">
							<div className="flex items-center justify-between">
								<h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
									今日复盘
								</h2>
								<button
									type="button"
									onClick={handleGenerateDayReview}
									className="inline-flex items-center gap-1 rounded-md border border-border/60 px-2 py-1 text-[11px] text-foreground/90 transition-colors hover:bg-fill-hover"
								>
									<Sparkles className="size-3 text-amber-700 dark:text-amber-400" />
									<span>一键生成复盘草稿</span>
								</button>
							</div>
							<textarea
								value={dayPlan.reviewNote}
								onChange={(e) =>
									persistDay({ ...dayPlan, reviewNote: e.target.value })
								}
								rows={8}
								placeholder="晚上点右上角「一键生成复盘草稿」，或直接记录今天进展、卡点和结论..."
								className="w-full resize-y rounded-lg border border-border/60 bg-muted/15 p-3 font-mono text-xs leading-relaxed text-foreground outline-none focus:border-ring"
							/>
						</section>

						<section className="space-y-2">
							<h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
								明天要做的（自动顺延至明日）
							</h2>
							<input
								type="text"
								value={newTomorrow}
								onChange={(e) => setNewTomorrow(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === "Enter" && newTomorrow.trim()) {
										persistDay(
											{
												...dayPlan,
												tomorrow: [...dayPlan.tomorrow, newTomorrow.trim()],
											},
											true,
										);
										setNewTomorrow("");
									}
								}}
								placeholder="记一条明天接着干的事，回车添加..."
								className="w-full rounded-md border border-border/60 bg-muted/15 px-2.5 py-1.5 text-xs text-foreground outline-none"
							/>
							{dayPlan.tomorrow.length > 0 && (
								<div className="space-y-1">
									{dayPlan.tomorrow.map((t, idx) => (
										<div
											key={`${t}-${idx}`}
											className="flex items-center justify-between gap-2 rounded-md border border-border/50 bg-muted/10 px-2.5 py-1 text-xs"
										>
											<span className="truncate text-foreground/90">{t}</span>
											<button
												type="button"
												onClick={() =>
													persistDay(
														{
															...dayPlan,
															tomorrow: dayPlan.tomorrow.filter(
																(_, i) => i !== idx,
															),
														},
														true,
													)
												}
												className="text-muted-foreground hover:text-destructive"
											>
												<Trash2 className="size-3" />
											</button>
										</div>
									))}
								</div>
							)}
						</section>

						{dayPlan.unplanned.length > 0 && (
							<section className="space-y-1.5">
								<h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
									计划外产出
								</h2>
								<div className="space-y-1">
									{dayPlan.unplanned.map((u) => (
										<div
											key={u.id}
											className="flex items-center justify-between gap-2 rounded-md border border-border/50 bg-muted/15 px-2.5 py-1.5 text-xs"
										>
											<button
												type="button"
												onClick={() => {
													if (u.workspaceId) {
														void navigate({
															to: "/workspace/$workspaceId",
															params: { workspaceId: u.workspaceId },
														});
													}
												}}
												className="truncate text-left text-foreground/90 hover:underline"
											>
												✅ {u.title}
											</button>
											<button
												type="button"
												onClick={() =>
													persistDay(
														{
															...dayPlan,
															unplanned: dayPlan.unplanned.filter(
																(x) => x.id !== u.id,
															),
														},
														true,
													)
												}
												className="text-muted-foreground hover:text-destructive"
											>
												<Trash2 className="size-3" />
											</button>
										</div>
									))}
								</div>
							</section>
						)}

						<section className="space-y-2">
							<div className="flex items-center justify-between">
								<h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
									今日活跃工作区（未关联目标）
								</h2>
								<span className="font-mono text-[11px] text-muted-foreground">
									{activeWorkspacesOnDay.length}
								</span>
							</div>
							{activeWorkspacesOnDay.length === 0 ? (
								<div className="rounded-md border border-dashed border-border/50 px-3 py-2 text-xs text-muted-foreground/60">
									暂无未关联的今日活跃工作区
								</div>
							) : (
								<div className="space-y-1">
									{activeWorkspacesOnDay.map((ws) => (
										<div
											key={ws.id}
											className="flex items-center justify-between gap-2 rounded-md border border-border/50 bg-muted/10 px-2.5 py-1.5 text-xs"
										>
											<button
												type="button"
												onClick={() =>
													void navigate({
														to: "/workspace/$workspaceId",
														params: { workspaceId: ws.id },
													})
												}
												className="min-w-0 flex-1 truncate text-left text-foreground/90 hover:underline"
											>
												{ws.name || ws.branch}
											</button>
											<button
												type="button"
												onClick={() =>
													persistDay(
														{
															...dayPlan,
															unplanned: [
																...dayPlan.unplanned,
																{
																	id: makeId("unplanned"),
																	title: ws.name || ws.branch,
																	workspaceId: ws.id,
																	workspaceName: ws.name || ws.branch,
																	status: "done",
																},
															],
														},
														true,
													)
												}
												className="shrink-0 rounded border border-border/60 px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-fill-hover hover:text-foreground"
											>
												+ 计划外
											</button>
										</div>
									))}
								</div>
							)}
						</section>
					</div>
				</div>
			) : (
				<div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
					{loading ? "加载中..." : "暂无数据"}
				</div>
			)}
		</div>
	);
}
