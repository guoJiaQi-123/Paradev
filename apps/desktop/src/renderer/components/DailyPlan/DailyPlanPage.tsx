import { toast } from "@superset/ui/sonner";
import { cn } from "@superset/ui/utils";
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
	Link2,
	Loader2,
	Play,
	Plus,
	RefreshCw,
	Sparkles,
	Trash2,
	Unlink,
	UploadCloud,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { env } from "renderer/env.renderer";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { useNewWorkspaceDraftStore } from "renderer/stores/new-workspace-draft";

type PlanPriority = "P0" | "P1" | "P2";
type PlanItemStatus = "todo" | "in_progress" | "done" | "dropped";

interface PlanItem {
	id: string;
	priority: PlanPriority;
	title: string;
	notes?: string;
	status: PlanItemStatus;
	workspaceId?: string | null;
	workspaceName?: string | null;
	projectName?: string | null;
	source?: string;
}

interface UnplannedItem {
	id: string;
	title: string;
	workspaceId?: string | null;
	workspaceName?: string | null;
	status: "done" | "in_progress";
}

interface DayPlanRecord {
	date: string;
	items: PlanItem[];
	unplanned: UnplannedItem[];
	tomorrow: string[];
	reviewNote: string;
	syncedPlanAt?: string | null;
	syncedReviewAt?: string | null;
	syncedDocUrl?: string | null;
	updatedAt: string;
}

interface WeekPlanRecord {
	weekKey: string;
	startDate: string;
	endDate: string;
	items: PlanItem[];
	reviewNote: string;
	syncedPlanAt?: string | null;
	syncedReviewAt?: string | null;
	syncedDocUrl?: string | null;
	updatedAt: string;
}

interface DailySummary {
	date: string;
	weekday: string;
	total: number;
	done: number;
	inProgress: number;
	todo: number;
	reviewNote: string;
	items: PlanItem[];
	unplanned: UnplannedItem[];
}

interface SyncConflictState {
	col: "plan" | "review";
	view: "day" | "week";
	current: string;
	url?: string;
}

const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

const PRIORITY_META: Record<
	PlanPriority,
	{ label: string; badgeClass: string; dotClass: string }
> = {
	P0: {
		label: "P0 · 核心必做",
		badgeClass: "bg-red-500/15 text-red-400 border-red-500/30",
		dotClass: "bg-red-500",
	},
	P1: {
		label: "P1 · 重要推进",
		badgeClass: "bg-amber-500/15 text-amber-400 border-amber-500/30",
		dotClass: "bg-amber-500",
	},
	P2: {
		label: "P2 · 顺手/探索",
		badgeClass: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
		dotClass: "bg-emerald-500",
	},
};

function todayBeijing(): string {
	const now = new Date(Date.now() + 8 * 3600 * 1000);
	const y = now.getUTCFullYear();
	const m = String(now.getUTCMonth() + 1).padStart(2, "0");
	const d = String(now.getUTCDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

function shiftDate(dateStr: string, deltaDays: number): string {
	const [y, m, d] = dateStr.split("-").map(Number);
	const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
	dt.setUTCDate(dt.getUTCDate() + deltaDays);
	return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function formatDayLabel(dateStr: string): string {
	const [y, m, d] = dateStr.split("-").map(Number);
	const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
	const wd = WEEKDAYS_ZH[dt.getUTCDay()] ?? "";
	return `${dateStr} ${wd}`;
}

function getIsoWeekKey(dateStr: string): string {
	const [y, m, d] = dateStr.split("-").map(Number);
	const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
	const dayNum = dt.getUTCDay() || 7;
	dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
	const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
	const weekNo = Math.ceil(
		((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
	);
	return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function shiftWeekKey(weekKey: string, deltaWeeks: number): string {
	const [yearStr, wStr] = weekKey.split("-W");
	const year = Number(yearStr);
	const week = Number(wStr);
	const jan4 = new Date(Date.UTC(year, 0, 4));
	const jan4Dow = jan4.getUTCDay() || 7;
	const monday = new Date(jan4);
	monday.setUTCDate(
		jan4.getUTCDate() - (jan4Dow - 1) + (week - 1 + deltaWeeks) * 7,
	);
	const mondayStr = `${monday.getUTCFullYear()}-${String(monday.getUTCMonth() + 1).padStart(2, "0")}-${String(monday.getUTCDate()).padStart(2, "0")}`;
	return getIsoWeekKey(mondayStr);
}

function makeId(prefix = "item"): string {
	return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function nextStatus(status: PlanItemStatus): PlanItemStatus {
	if (status === "todo") return "in_progress";
	if (status === "in_progress") return "done";
	return "todo";
}

function apiUrl(path: string): string {
	return `${env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "")}${path}`;
}

export function DailyPlanPage() {
	const navigate = useNavigate();
	const { workspaces: allWorkspaces } = useHostWorkspaces();

	const [view, setView] = useState<"day" | "week">("day");
	const [date, setDate] = useState<string>(() => todayBeijing());
	const [weekKey, setWeekKey] = useState<string>(() =>
		getIsoWeekKey(todayBeijing()),
	);

	const [dayPlan, setDayPlan] = useState<DayPlanRecord | null>(null);
	const [carryOver, setCarryOver] = useState<{
		fromDate: string | null;
		items: PlanItem[];
	}>({ fromDate: null, items: [] });

	const [weekPlan, setWeekPlan] = useState<WeekPlanRecord | null>(null);
	const [dailySummaries, setDailySummaries] = useState<DailySummary[]>([]);

	const [loading, setLoading] = useState(false);
	const [saving, setSaving] = useState(false);
	const [syncingCol, setSyncingCol] = useState<"plan" | "review" | null>(null);
	const [syncConflict, setSyncConflict] = useState<SyncConflictState | null>(
		null,
	);
	const [error, setError] = useState<string | null>(null);

	// New item composer
	const [newPriority, setNewPriority] = useState<PlanPriority>("P0");
	const [newTitle, setNewTitle] = useState("");
	const [newTomorrow, setNewTomorrow] = useState("");
	const [linkingItemId, setLinkingItemId] = useState<string | null>(null);
	const [editingItemId, setEditingItemId] = useState<string | null>(null);
	const [editingTitle, setEditingTitle] = useState("");
	const [editingNotes, setEditingNotes] = useState("");

	const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const fetchDay = useCallback(async (targetDate: string) => {
		setLoading(true);
		setError(null);
		try {
			const res = await fetch(
				apiUrl(`/api/daily-plan?view=day&date=${encodeURIComponent(targetDate)}`),
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const data = (await res.json()) as {
				day: DayPlanRecord;
				carryOver: { fromDate: string | null; items: PlanItem[] };
				weekKey: string;
			};
			setDayPlan(data.day);
			setCarryOver(data.carryOver ?? { fromDate: null, items: [] });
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
			const res = await fetch(
				apiUrl(
					`/api/daily-plan?view=week&week=${encodeURIComponent(targetWeek)}`,
				),
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const data = (await res.json()) as {
				week: WeekPlanRecord;
				dailySummaries: DailySummary[];
			};
			setWeekPlan(data.week);
			setDailySummaries(data.dailySummaries ?? []);
		} catch (err) {
			setError(err instanceof Error ? err.message : "加载周计划失败");
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		if (view === "day") {
			void fetchDay(date);
		} else {
			void fetchWeek(weekKey);
		}
	}, [view, date, weekKey, fetchDay, fetchWeek]);

	const persistDay = useCallback((next: DayPlanRecord, immediate = false) => {
		setDayPlan(next);
		if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
		const run = async () => {
			setSaving(true);
			try {
				const res = await fetch(apiUrl("/api/daily-plan"), {
					method: "PUT",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ view: "day", day: next }),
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
		if (immediate) {
			void run();
		} else {
			saveTimerRef.current = setTimeout(() => void run(), 450);
		}
	}, []);

	const persistWeek = useCallback((next: WeekPlanRecord, immediate = false) => {
		setWeekPlan(next);
		if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
		const run = async () => {
			setSaving(true);
			try {
				const res = await fetch(apiUrl("/api/daily-plan"), {
					method: "PUT",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ view: "week", week: next }),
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
		if (immediate) {
			void run();
		} else {
			saveTimerRef.current = setTimeout(() => void run(), 450);
		}
	}, []);

	const activeItems =
		view === "day" ? (dayPlan?.items ?? []) : (weekPlan?.items ?? []);

	const updateItems = useCallback(
		(updater: (prev: PlanItem[]) => PlanItem[]) => {
			if (view === "day" && dayPlan) {
				persistDay({ ...dayPlan, items: updater(dayPlan.items) }, true);
			} else if (view === "week" && weekPlan) {
				persistWeek({ ...weekPlan, items: updater(weekPlan.items) }, true);
			}
		},
		[view, dayPlan, weekPlan, persistDay, persistWeek],
	);

	const handleAddItem = () => {
		const title = newTitle.trim();
		if (!title) return;
		const item: PlanItem = {
			id: makeId("goal"),
			priority: newPriority,
			title,
			status: "todo",
			source: "手动",
		};
		updateItems((prev) => [...prev, item]);
		setNewTitle("");
	};

	const handleLaunchWorkspaceForItem = (item: PlanItem) => {
		if (item.workspaceId) {
			void navigate({
				to: "/workspace/$workspaceId",
				params: { workspaceId: item.workspaceId },
			});
			return;
		}
		const prompt = [
			`[${item.priority}] ${item.title}`,
			item.notes?.trim() ? `背景与要求：${item.notes.trim()}` : "",
		]
			.filter(Boolean)
			.join("\n\n");
		const draftStore = useNewWorkspaceDraftStore.getState();
		draftStore.updateDraft({
			promptDraft: [{ type: "text", text: prompt }],
			workspaceName: item.title.slice(0, 40),
		});
		void navigate({ to: "/new-workspace" });
	};

	const handleCarryOver = () => {
		if (!dayPlan || carryOver.items.length === 0) return;
		const existingTitles = new Set(
			dayPlan.items.map((it) => it.title.trim().toLowerCase()),
		);
		const toAdd: PlanItem[] = [];
		for (const item of carryOver.items) {
			if (existingTitles.has(item.title.trim().toLowerCase())) continue;
			toAdd.push({
				...item,
				id: makeId("carry"),
				status: item.status === "in_progress" ? "in_progress" : "todo",
				source: item.source ?? `顺延自 ${carryOver.fromDate}`,
			});
		}
		if (toAdd.length === 0) {
			toast.info("昨日未完成项已在今日列表中");
			return;
		}
		persistDay({ ...dayPlan, items: [...dayPlan.items, ...toAdd] }, true);
		toast.success(`已顺延 ${toAdd.length} 条未完成目标到今天`);
	};

	const handleGenerateDayReview = () => {
		if (!dayPlan) return;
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
			}
		}

		const doneDaily = dailySummaries.flatMap((d) =>
			d.items
				.filter((it) => it.status === "done")
				.map((it) => `${d.weekday}：${it.title}`),
		);
		if (doneDaily.length > 0) {
			lines.push("每日已完成汇总");
			for (const entry of doneDaily) {
				lines.push(`- ✅ ${entry}`);
			}
		}

		const pendingDaily = dailySummaries.flatMap((d) =>
			d.items
				.filter((it) => it.status === "in_progress")
				.map((it) => `${d.weekday}：${it.title}`),
		);
		if (pendingDaily.length > 0) {
			lines.push("进行中 / 待延续");
			for (const entry of pendingDaily) {
				lines.push(`- ⏳ ${entry}`);
			}
		}

		persistWeek({ ...weekPlan, reviewNote: lines.join("\n") }, true);
		toast.success("已聚合本周复盘草稿");
	};

	const handleSyncLark = async (
		col: "plan" | "review",
		mode: "append" | "replace" | null = null,
	) => {
		setSyncingCol(col);
		setSyncConflict(null);
		try {
			const res = await fetch(apiUrl("/api/daily-plan"), {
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

	// Discover workspaces active on the selected day (Beijing date) not yet linked
	const linkedWorkspaceIds = useMemo(() => {
		const set = new Set<string>();
		for (const it of dayPlan?.items ?? []) {
			if (it.workspaceId) set.add(it.workspaceId);
		}
		for (const u of dayPlan?.unplanned ?? []) {
			if (u.workspaceId) set.add(u.workspaceId);
		}
		return set;
	}, [dayPlan]);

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

	const stats = useMemo(() => {
		const list = activeItems.filter((it) => it.status !== "dropped");
		const done = list.filter((it) => it.status === "done").length;
		const inProgress = list.filter((it) => it.status === "in_progress").length;
		return { total: list.length, done, inProgress };
	}, [activeItems]);

	const currentDocUrl =
		view === "day" ? dayPlan?.syncedDocUrl : weekPlan?.syncedDocUrl;

	return (
		<div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-background">
			{/* Top Header */}
			<header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 px-5 py-3">
				<div className="flex items-center gap-3">
					<div className="inline-flex items-center rounded-md border border-border/60 bg-muted/40 p-0.5 text-xs">
						<button
							type="button"
							onClick={() => setView("day")}
							className={cn(
								"rounded px-2.5 py-1 font-medium transition-colors",
								view === "day"
									? "bg-background text-foreground shadow-xs"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							日计划
						</button>
						<button
							type="button"
							onClick={() => setView("week")}
							className={cn(
								"rounded px-2.5 py-1 font-medium transition-colors",
								view === "week"
									? "bg-background text-foreground shadow-xs"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							周计划
						</button>
					</div>

					<div className="flex items-center gap-1">
						<button
							type="button"
							aria-label="上一天/周"
							onClick={() =>
								view === "day"
									? setDate((d) => shiftDate(d, -1))
									: setWeekKey((w) => shiftWeekKey(w, -1))
							}
							className="flex size-7 items-center justify-center rounded-md border border-border/50 text-muted-foreground hover:bg-fill-hover hover:text-foreground"
						>
							<ChevronLeft className="size-4" />
						</button>
						<div className="flex min-w-[156px] items-center justify-center gap-1.5 px-2 font-mono text-xs font-medium text-foreground">
							<Calendar className="size-3.5 text-muted-foreground" />
							{view === "day"
								? formatDayLabel(date)
								: weekPlan
									? `${weekKey} · ${weekPlan.startDate.slice(5)}~${weekPlan.endDate.slice(5)}`
									: weekKey}
						</div>
						<button
							type="button"
							aria-label="下一天/周"
							onClick={() =>
								view === "day"
									? setDate((d) => shiftDate(d, 1))
									: setWeekKey((w) => shiftWeekKey(w, 1))
							}
							className="flex size-7 items-center justify-center rounded-md border border-border/50 text-muted-foreground hover:bg-fill-hover hover:text-foreground"
						>
							<ChevronRight className="size-4" />
						</button>
						<button
							type="button"
							onClick={() => {
								const t = todayBeijing();
								if (view === "day") setDate(t);
								else setWeekKey(getIsoWeekKey(t));
							}}
							className="ml-1 rounded-md border border-border/50 px-2 py-1 text-xs text-muted-foreground hover:bg-fill-hover hover:text-foreground"
						>
							{view === "day" ? "今天" : "本周"}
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
						disabled={syncingCol !== null}
						onClick={() => void handleSyncLark("plan")}
						className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/30 px-2.5 py-1.5 text-xs text-foreground transition-colors hover:bg-fill-hover disabled:opacity-50"
					>
						{syncingCol === "plan" ? (
							<Loader2 className="size-3.5 animate-spin" />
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
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<UploadCloud className="size-3.5" />
						)}
						<span>同步复盘到飞书</span>
					</button>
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
						onClick={() =>
							view === "day" ? void fetchDay(date) : void fetchWeek(weekKey)
						}
						className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-fill-hover hover:text-foreground"
					>
						<RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
					</button>
				</div>
			</header>

			{/* Optional Lark sync conflict banner */}
			{syncConflict && (
				<div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-5 py-2 text-xs">
					<div className="min-w-0 flex-1 text-amber-200">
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
							className="rounded bg-amber-500/20 px-2 py-1 text-amber-200 hover:bg-amber-500/30"
						>
							追加在后面
						</button>
						<button
							type="button"
							onClick={() => void handleSyncLark(syncConflict.col, "replace")}
							className="rounded bg-red-500/20 px-2 py-1 text-red-200 hover:bg-red-500/30"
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
				<div className="border-b border-red-500/30 bg-red-500/10 px-5 py-2 text-xs text-red-300">
					{error}
				</div>
			)}

			{/* Main 2-column body */}
			<div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-border/60 overflow-y-auto lg:grid-cols-12 lg:divide-x lg:divide-y-0">
				{/* Left Column: Goals (P0 / P1 / P2) */}
				<div className="flex flex-col gap-4 overflow-y-auto p-5 lg:col-span-7">
					{/* Carry-over banner in Day view */}
					{view === "day" && uncarriedCount > 0 && (
						<div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-xs">
							<span className="text-foreground/90">
								上一工作日（{carryOver.fromDate}）有{" "}
								<b>{uncarriedCount}</b> 条未完成或明日待办
							</span>
							<button
								type="button"
								onClick={handleCarryOver}
								className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-500/20 px-2.5 py-1 font-medium text-amber-300 transition-colors hover:bg-amber-500/30"
							>
								<span>一键顺延到今天</span>
								<ArrowRight className="size-3" />
							</button>
						</div>
					)}

					{/* Quick add composer */}
					<div className="flex items-center gap-2 rounded-lg border border-border/70 bg-muted/20 p-2">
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
									handleAddItem();
								}
							}}
							placeholder={
								view === "day"
									? "写一条今天的目标，回车添加..."
									: "写一条本周关键目标，回车添加..."
							}
							className="min-w-0 flex-1 bg-transparent px-1 text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
						/>
						<button
							type="button"
							onClick={handleAddItem}
							disabled={!newTitle.trim()}
							className="inline-flex shrink-0 items-center gap-1 rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-40"
						>
							<Plus className="size-3.5" />
							<span>添加</span>
						</button>
					</div>

					{/* Priority groups */}
					{(["P0", "P1", "P2"] as const).map((prio) => {
						const group = activeItems.filter(
							(it) => it.priority === prio && it.status !== "dropped",
						);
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
										<span className={cn("size-1.5 rounded-full", meta.dotClass)} />
										{meta.label}
									</span>
									<span className="font-mono text-[11px] text-muted-foreground">
										{group.length}
									</span>
								</div>

								{group.length === 0 ? (
									<div className="rounded-md border border-dashed border-border/50 px-3 py-2 text-xs text-muted-foreground/50">
										暂无 {prio} 目标
									</div>
								) : (
									<div className="space-y-1.5">
										{group.map((item) => {
											const isEditing = editingItemId === item.id;
											const isLinking = linkingItemId === item.id;
											return (
												<div
													key={item.id}
													className="group rounded-lg border border-border/60 bg-muted/15 px-3 py-2 transition-colors hover:border-border"
												>
													<div className="flex items-start gap-2.5">
														<button
															type="button"
															title="点击切换状态（待办 → 进行中 → 已完成）"
															onClick={() =>
																updateItems((prev) =>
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
																<Clock className="size-4 text-amber-400" />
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
																				updateItems((prev) =>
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
																				updateItems((prev) =>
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
																	<div
																		className={cn(
																			"text-sm leading-snug",
																			item.status === "done"
																				? "text-muted-foreground line-through"
																				: "text-foreground",
																		)}
																	>
																		{item.title}
																	</div>
																	{item.notes && (
																		<div className="mt-0.5 text-xs text-muted-foreground">
																			{item.notes}
																		</div>
																	)}
																</div>
															)}

															{/* Workspace link / launch row */}
															<div className="mt-1.5 flex flex-wrap items-center gap-1.5">
																{item.workspaceId ? (
																	<span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
																		<button
																			type="button"
																			onClick={() =>
																				handleLaunchWorkspaceForItem(item)
																			}
																			className="inline-flex items-center gap-1 hover:underline"
																		>
																			<Link2 className="size-3" />
																			<span className="max-w-[200px] truncate">
																				{item.workspaceName || "已关联工作区"}
																			</span>
																		</button>
																		<button
																			type="button"
																			title="解除关联"
																			onClick={() =>
																				updateItems((prev) =>
																					prev.map((x) =>
																						x.id === item.id
																							? {
																									...x,
																									workspaceId: null,
																									workspaceName: null,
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
																) : (
																	<>
																		<button
																			type="button"
																			onClick={() =>
																				handleLaunchWorkspaceForItem(item)
																			}
																			className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background/70 px-2 py-0.5 text-[11px] text-foreground/85 transition-colors hover:bg-fill-hover"
																		>
																			<Play className="size-2.5 fill-current" />
																			<span>去执行</span>
																		</button>
																		<button
																			type="button"
																			onClick={() =>
																				setLinkingItemId(
																					isLinking ? null : item.id,
																				)
																			}
																			className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
																		>
																			<Link2 className="size-3" />
																			<span>关联工作区</span>
																		</button>
																	</>
																)}
																{item.source && item.source !== "手动" && (
																	<span className="text-[10px] text-muted-foreground/70">
																		· {item.source}
																	</span>
																)}
															</div>

															{isLinking && (
																<div className="mt-2 max-h-40 overflow-y-auto rounded-md border border-border bg-popover p-1">
																	{recentWorkspacesForLink.length === 0 ? (
																		<div className="px-2 py-1 text-xs text-muted-foreground">
																			暂无可关联工作区
																		</div>
																	) : (
																		recentWorkspacesForLink.map((ws) => (
																			<button
																				key={ws.id}
																				type="button"
																				onClick={() => {
																					updateItems((prev) =>
																						prev.map((x) =>
																							x.id === item.id
																								? {
																										...x,
																										workspaceId: ws.id,
																										workspaceName:
																											ws.name || ws.branch,
																										status:
																											x.status === "todo"
																												? "in_progress"
																												: x.status,
																									}
																								: x,
																						),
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
															<select
																aria-label="修改优先级"
																value={item.priority}
																onChange={(e) => {
																	const nextP = e.target.value as PlanPriority;
																	updateItems((prev) =>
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
																	updateItems((prev) =>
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

				{/* Right Column: Review + Active Workspaces (Day) OR 7-day Rollup (Week) */}
				<div className="flex flex-col gap-5 overflow-y-auto p-5 lg:col-span-5">
					{view === "day" && dayPlan ? (
						<>
							{/* Daily Review */}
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
										<Sparkles className="size-3 text-amber-400" />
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

							{/* Tomorrow Carry-over List */}
							<section className="space-y-2">
								<h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
									明天要做的（自动顺延至明日）
								</h2>
								<div className="flex items-center gap-1.5">
									<input
										type="text"
										value={newTomorrow}
										onChange={(e) => setNewTomorrow(e.target.value)}
										onKeyDown={(e) => {
											if (e.key === "Enter" && newTomorrow.trim()) {
												persistDay(
													{
														...dayPlan,
														tomorrow: [
															...dayPlan.tomorrow,
															newTomorrow.trim(),
														],
													},
													true,
												);
												setNewTomorrow("");
											}
										}}
										placeholder="记一条明天接着干的事，回车添加..."
										className="min-w-0 flex-1 rounded-md border border-border/60 bg-muted/15 px-2.5 py-1.5 text-xs text-foreground outline-none"
									/>
								</div>
								{dayPlan.tomorrow.length > 0 && (
									<div className="space-y-1">
										{dayPlan.tomorrow.map((t, idx) => (
											<div
												key={`${t}-${idx}`}
												className="flex items-center justify-between gap-2 rounded-md border border-border/50 bg-muted/10 px-2.5 py-1 text-xs"
											>
												<span className="truncate text-foreground/90">
													{t}
												</span>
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

							{/* Unplanned items */}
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

							{/* Auto-discovered active workspaces today */}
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
						</>
					) : view === "week" && weekPlan ? (
						<>
							{/* 7-day progress rollup */}
							<section className="space-y-2">
								<h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
									本周每日推进
								</h2>
								<div className="space-y-1.5">
									{dailySummaries.map((d) => {
										const pct =
											d.total > 0 ? Math.round((d.done / d.total) * 100) : 0;
										return (
											<button
												key={d.date}
												type="button"
												onClick={() => {
													setDate(d.date);
													setView("day");
												}}
												className="flex w-full items-center gap-3 rounded-lg border border-border/60 bg-muted/15 px-3 py-2 text-left transition-colors hover:border-border hover:bg-muted/30"
											>
												<span className="w-24 shrink-0 font-mono text-xs text-foreground">
													{d.date.slice(5)} {d.weekday}
												</span>
												<div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
													<div
														className="h-full rounded-full bg-emerald-500 transition-all"
														style={{ width: `${pct}%` }}
													/>
												</div>
												<span className="w-12 shrink-0 text-right font-mono text-[11px] text-muted-foreground">
													{d.done}/{d.total}
												</span>
											</button>
										);
									})}
								</div>
							</section>

							{/* Weekly Review */}
							<section className="space-y-2">
								<div className="flex items-center justify-between">
									<h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
										本周复盘
									</h2>
									<button
										type="button"
										onClick={handleGenerateWeekReview}
										className="inline-flex items-center gap-1 rounded-md border border-border/60 px-2 py-1 text-[11px] text-foreground/90 transition-colors hover:bg-fill-hover"
									>
										<Sparkles className="size-3 text-amber-400" />
										<span>一键汇总本周复盘</span>
									</button>
								</div>
								<textarea
									value={weekPlan.reviewNote}
									onChange={(e) =>
										persistWeek({ ...weekPlan, reviewNote: e.target.value })
									}
									rows={10}
									placeholder="点击「一键汇总本周复盘」自动聚合 7 天产出，或直接补充本周总结..."
									className="w-full resize-y rounded-lg border border-border/60 bg-muted/15 p-3 font-mono text-xs leading-relaxed text-foreground outline-none focus:border-ring"
								/>
							</section>
						</>
					) : (
						<div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
							{loading ? "加载中..." : "暂无数据"}
						</div>
					)}
				</div>
			</div>
		</div>
	);
}
