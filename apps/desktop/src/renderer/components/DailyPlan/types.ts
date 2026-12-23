export type PlanPriority = "P0" | "P1" | "P2";
export type PlanItemStatus = "todo" | "in_progress" | "done" | "dropped";
export type PlanViewMode = "day" | "week" | "month";

export interface PlanSubtask {
	id: string;
	title: string;
	done: boolean;
}

export interface PlanWorkspaceLink {
	id: string;
	name: string;
}

export interface PlanGroupLink {
	id: string;
	name: string;
	tag?: string | null;
	projectId?: string | null;
}

export type RecurringFrequency = "daily" | "weekdays" | "weekly";

export interface RecurringRule {
	id: string;
	priority: PlanPriority;
	title: string;
	notes?: string;
	frequency: RecurringFrequency;
	startDate: string;
	days: number;
	endDate: string;
	createdAt: string;
}

export interface PlanItem {
	id: string;
	priority: PlanPriority;
	title: string;
	notes?: string;
	status: PlanItemStatus;
	subtasks?: PlanSubtask[];
	workspaces?: PlanWorkspaceLink[];
	groups?: PlanGroupLink[];
	workspaceId?: string | null;
	workspaceName?: string | null;
	projectName?: string | null;
	source?: string;
	recurringId?: string | null;
}

export function getItemWorkspaces(item: PlanItem): PlanWorkspaceLink[] {
	const list: PlanWorkspaceLink[] = [...(item.workspaces ?? [])];
	if (item.workspaceId && !list.some((w) => w.id === item.workspaceId)) {
		list.push({
			id: item.workspaceId,
			name: item.workspaceName || "已关联工作区",
		});
	}
	return list;
}

export function withItemWorkspaces(
	item: PlanItem,
	workspaces: PlanWorkspaceLink[],
): PlanItem {
	return {
		...item,
		workspaces,
		workspaceId: workspaces[0]?.id ?? null,
		workspaceName: workspaces[0]?.name ?? null,
	};
}

export interface UnplannedItem {
	id: string;
	title: string;
	workspaceId?: string | null;
	workspaceName?: string | null;
	status: "done" | "in_progress";
}

export interface DayPlanRecord {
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

export interface PlanSessionLine {
	workspaceId: string;
	workspace: string;
	/** Set for a chat; an agent in a terminal has only `terminalId`. */
	chatSessionId: string | null;
	terminalId: string;
	title: string;
	turns: number;
	running: boolean;
}

/** What the API adds to a day from the host's activity record and the week's goals. */
export interface DayPlanInsights {
	projects: PlanItem[];
	activity: {
		goals: Record<string, PlanSessionLine[]>;
		unplanned: {
			workspaceId: string;
			name: string;
			sessions: PlanSessionLine[];
		}[];
	};
	reviewDraft: string[];
	longRunning: string[];
}

export const EMPTY_INSIGHTS: DayPlanInsights = {
	projects: [],
	activity: { goals: {}, unplanned: [] },
	reviewDraft: [],
	longRunning: [],
};

export interface WeekPlanRecord {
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

export interface MonthPlanRecord {
	month: string; // YYYY-MM
	items: PlanItem[];
	reviewNote: string;
	updatedAt: string;
}

export interface DailySummary {
	date: string;
	weekday: string;
	total: number;
	done: number;
	inProgress: number;
	todo: number;
	reviewNote: string;
	items: PlanItem[];
	unplanned: UnplannedItem[];
	record: DayPlanRecord;
}

export interface MonthDaySummary {
	date: string;
	total: number;
	done: number;
	inProgress: number;
	todo: number;
	hasReview: boolean;
	items: PlanItem[];
	unplannedCount: number;
}

export const WEEKDAYS_ZH = [
	"周日",
	"周一",
	"周二",
	"周三",
	"周四",
	"周五",
	"周六",
];
export const WEEKDAYS_MON_FIRST = [
	"周一",
	"周二",
	"周三",
	"周四",
	"周五",
	"周六",
	"周日",
];

export const PRIORITY_META: Record<
	PlanPriority,
	{ label: string; badgeClass: string; dotClass: string; borderClass: string }
> = {
	P0: {
		label: "P0 · 核心必做",
		badgeClass:
			"bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30",
		dotClass: "bg-red-500",
		borderClass: "border-l-red-500/70",
	},
	P1: {
		label: "P1 · 重要推进",
		badgeClass:
			"bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
		dotClass: "bg-amber-500",
		borderClass: "border-l-amber-400/70",
	},
	P2: {
		label: "P2 · 顺手/探索",
		badgeClass:
			"bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
		dotClass: "bg-emerald-500",
		borderClass: "border-l-emerald-500/70",
	},
};

export const RECURRING_DAYS = 30;
export const RECURRING_OPTIONS: { value: RecurringFrequency; label: string }[] =
	[
		{ value: "daily", label: "每天" },
		{ value: "weekdays", label: "工作日" },
		{ value: "weekly", label: "每周" },
	];

export function todayBeijing(now: Date = new Date()): string {
	const beijing = new Date(now.getTime() + 8 * 3600 * 1000);
	const y = beijing.getUTCFullYear();
	const m = String(beijing.getUTCMonth() + 1).padStart(2, "0");
	const d = String(beijing.getUTCDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

export function shiftDate(dateStr: string, deltaDays: number): string {
	const [y, m, d] = dateStr.split("-").map(Number);
	const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
	dt.setUTCDate(dt.getUTCDate() + deltaDays);
	return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function formatDayLabel(dateStr: string): string {
	const [y, m, d] = dateStr.split("-").map(Number);
	const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
	const wd = WEEKDAYS_ZH[dt.getUTCDay()] ?? "";
	return `${dateStr} ${wd}`;
}

export function getIsoWeekKey(dateStr: string): string {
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

export function shiftWeekKey(weekKey: string, deltaWeeks: number): string {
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

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
	const [y, m] = monthKey.split("-").map(Number);
	const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1 + deltaMonths, 1));
	return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function formatMonthLabel(monthKey: string): string {
	const [y, m] = monthKey.split("-");
	return `${y} 年 ${Number(m)} 月`;
}

export function makeId(prefix = "item"): string {
	return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function nextStatus(status: PlanItemStatus): PlanItemStatus {
	if (status === "todo") return "in_progress";
	if (status === "in_progress") return "done";
	return "todo";
}

export function subtaskProgress(item: PlanItem): {
	total: number;
	done: number;
} {
	const subs = item.subtasks ?? [];
	return {
		total: subs.length,
		done: subs.filter((s) => s.done).length,
	};
}
