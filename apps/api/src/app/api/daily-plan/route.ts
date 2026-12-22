import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { type NextRequest, NextResponse } from "next/server";
import {
	type DayActivity,
	daysOnPlan,
	formatReview,
	isSameGoal,
	type LinkChange,
	LONG_RUNNING_DAYS,
	linkWorkspace,
	planDayActivity,
	reviewDraft,
	unlinkWorkspace,
	withDayReview,
} from "@/lib/daily-plan";
import { refuseSignedOut } from "@/lib/refuse-signed-out";
import { readSynced } from "@/lib/synced-json";

export const dynamic = "force-dynamic";

export type PlanPriority = "P0" | "P1" | "P2";
export type PlanItemStatus = "todo" | "in_progress" | "done" | "dropped";
const PLAN_STATUSES: PlanItemStatus[] = [
	"todo",
	"in_progress",
	"done",
	"dropped",
];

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

export type RecurringFrequency = "daily" | "weekdays" | "weekly";

export interface RecurringRule {
	id: string;
	priority: PlanPriority;
	title: string;
	notes?: string;
	subtasks?: Array<{ title: string }>;
	frequency: RecurringFrequency;
	startDate: string; // YYYY-MM-DD
	days: number; // e.g. 30
	endDate: string; // YYYY-MM-DD
	createdAt: string;
}

export interface UnplannedItem {
	id: string;
	title: string;
	workspaceId?: string | null;
	workspaceName?: string | null;
	status: "done" | "in_progress";
}

export interface DayPlanRecord {
	date: string; // YYYY-MM-DD
	items: PlanItem[];
	unplanned: UnplannedItem[];
	tomorrow: string[];
	reviewNote: string;
	syncedPlanAt?: string | null;
	syncedReviewAt?: string | null;
	syncedDocUrl?: string | null;
	updatedAt: string;
}

export interface WeekPlanRecord {
	weekKey: string; // YYYY-Www
	startDate: string; // YYYY-MM-DD (Monday)
	endDate: string; // YYYY-MM-DD (Sunday)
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

function resolveEvolvingDir(): string {
	if (process.env.PARADEV_EVOLVING_DIR) return process.env.PARADEV_EVOLVING_DIR;
	if (existsSync("/data00/workspace/evolving")) {
		return "/data00/workspace/evolving";
	}
	return join(homedir(), "evolving");
}

function getPlanDataRoot(): string {
	return join(resolveEvolvingDir(), "daily-plan");
}

function isValidDateKey(value: string): boolean {
	return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isValidWeekKey(value: string): boolean {
	return /^\d{4}-W\d{2}$/.test(value);
}

function isValidMonthKey(value: string): boolean {
	return /^\d{4}-\d{2}$/.test(value);
}

function formatDateUTC(d: Date): string {
	const y = d.getUTCFullYear();
	const m = String(d.getUTCMonth() + 1).padStart(2, "0");
	const day = String(d.getUTCDate()).padStart(2, "0");
	return `${y}-${m}-${day}`;
}

function todayBeijing(): string {
	const now = new Date(Date.now() + 8 * 3600 * 1000);
	return formatDateUTC(now);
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

function getWeekBounds(weekKey: string): {
	startDate: string;
	endDate: string;
	dates: string[];
} {
	const [yearStr, wStr] = weekKey.split("-W");
	const year = Number(yearStr);
	const week = Number(wStr);
	const jan4 = new Date(Date.UTC(year, 0, 4));
	const jan4Dow = jan4.getUTCDay() || 7;
	const monday = new Date(jan4);
	monday.setUTCDate(jan4.getUTCDate() - (jan4Dow - 1) + (week - 1) * 7);
	const dates: string[] = [];
	for (let i = 0; i < 7; i += 1) {
		const cur = new Date(monday);
		cur.setUTCDate(monday.getUTCDate() + i);
		dates.push(formatDateUTC(cur));
	}
	return {
		startDate: dates[0] ?? "",
		endDate: dates[6] ?? "",
		dates,
	};
}

function emptyDayRecord(date: string): DayPlanRecord {
	return {
		date,
		items: [],
		unplanned: [],
		tomorrow: [],
		reviewNote: "",
		syncedPlanAt: null,
		syncedReviewAt: null,
		syncedDocUrl: null,
		updatedAt: new Date().toISOString(),
	};
}

function emptyWeekRecord(weekKey: string): WeekPlanRecord {
	const { startDate, endDate } = getWeekBounds(weekKey);
	return {
		weekKey,
		startDate,
		endDate,
		items: [],
		reviewNote: "",
		syncedPlanAt: null,
		syncedReviewAt: null,
		syncedDocUrl: null,
		updatedAt: new Date().toISOString(),
	};
}

function emptyMonthRecord(month: string): MonthPlanRecord {
	return {
		month,
		items: [],
		reviewNote: "",
		updatedAt: new Date().toISOString(),
	};
}

function getMonthDates(month: string): string[] {
	const [y, m] = month.split("-").map(Number);
	const totalDays = new Date(Date.UTC(y || 2026, m || 1, 0)).getUTCDate();
	const dates: string[] = [];
	for (let d = 1; d <= totalDays; d += 1) {
		dates.push(
			`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
		);
	}
	return dates;
}

function expandRecurringDates(
	startDate: string,
	days: number,
	frequency: RecurringFrequency,
): { dates: string[]; endDate: string } {
	const clampedDays = Math.max(1, Math.min(365, Math.round(days)));
	const [y, m, d] = startDate.split("-").map(Number);
	const base = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
	const startDow = base.getUTCDay();
	const dates: string[] = [];
	let endDate = startDate;

	for (let offset = 0; offset < clampedDays; offset += 1) {
		const cur = new Date(base);
		cur.setUTCDate(base.getUTCDate() + offset);
		const ds = formatDateUTC(cur);
		endDate = ds;
		const dow = cur.getUTCDay();
		if (frequency === "weekdays" && (dow === 0 || dow === 6)) continue;
		if (frequency === "weekly" && dow !== startDow) continue;
		dates.push(ds);
	}
	return { dates, endDate };
}

function recurringLabel(frequency: RecurringFrequency): string {
	if (frequency === "weekdays") return "周期 · 工作日";
	if (frequency === "weekly") return "周期 · 每周";
	return "周期 · 每天";
}

function parseFrequency(value?: string): RecurringFrequency {
	return value === "weekdays" || value === "weekly" ? value : "daily";
}

function newRecurringRule(fields: {
	priority: PlanPriority;
	title: string;
	notes?: string;
	frequency: RecurringFrequency;
	startDate: string;
	days?: number;
}): { rule: RecurringRule; dates: string[] } {
	const days = Math.max(
		1,
		Math.min(365, Math.round(Number(fields.days ?? 30) || 30)),
	);
	const { dates, endDate } = expandRecurringDates(
		fields.startDate,
		days,
		fields.frequency,
	);
	return {
		rule: {
			id: `rec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
			priority: fields.priority,
			title: fields.title,
			notes: fields.notes,
			frequency: fields.frequency,
			startDate: fields.startDate,
			days,
			endDate,
			createdAt: new Date().toISOString(),
		},
		dates,
	};
}

type GoalLinks = Pick<
	PlanItem,
	"workspaces" | "groups" | "workspaceId" | "workspaceName" | "projectName"
>;

async function placeRecurring(
	rule: RecurringRule,
	dates: string[],
	links: GoalLinks,
): Promise<number> {
	const source = recurringLabel(rule.frequency);
	const titleKey = rule.title.toLowerCase();
	let createdCount = 0;
	for (const targetDate of dates) {
		const dayPath = dayPathOf(targetDate);
		const rec =
			(await readJsonFile<DayPlanRecord>(dayPath)) ??
			emptyDayRecord(targetDate);
		const exists = rec.items.some(
			(it) =>
				it.status !== "dropped" &&
				(it.recurringId === rule.id ||
					it.title.trim().toLowerCase() === titleKey),
		);
		if (exists) continue;
		const item: PlanItem = {
			id: `recitem-${rule.id}-${targetDate}`,
			priority: rule.priority,
			title: rule.title,
			notes: rule.notes,
			status: "todo",
			source,
			recurringId: rule.id,
			...links,
		};
		await writeJsonAtomic(dayPath, {
			...rec,
			items: [...rec.items, item],
			updatedAt: new Date().toISOString(),
		});
		createdCount += 1;
	}
	return createdCount;
}

async function readRecurringRules(): Promise<RecurringRule[]> {
	const filePath = join(getPlanDataRoot(), "recurring.json");
	const data = await readJsonFile<{ rules?: RecurringRule[] }>(filePath);
	return Array.isArray(data?.rules) ? data.rules : [];
}

async function writeRecurringRules(rules: RecurringRule[]): Promise<void> {
	const filePath = join(getPlanDataRoot(), "recurring.json");
	await writeJsonAtomic(filePath, {
		rules,
		updatedAt: new Date().toISOString(),
	});
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
	try {
		const raw = await readFile(filePath, "utf-8");
		return JSON.parse(raw) as T;
	} catch {
		return null;
	}
}

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
	const dir = filePath.slice(0, filePath.lastIndexOf("/"));
	await mkdir(dir, { recursive: true });
	const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
	await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf-8");
	await rename(tmp, filePath);
}

async function findCarryOverItems(
	targetDate: string,
): Promise<{ fromDate: string | null; items: PlanItem[] }> {
	const daysDir = join(getPlanDataRoot(), "days");
	let files: string[] = [];
	try {
		files = (await readdir(daysDir))
			.filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
			.map((f) => f.replace(/\.json$/, ""))
			.filter((d) => d < targetDate)
			.sort()
			.reverse();
	} catch {
		return { fromDate: null, items: [] };
	}

	for (const prevDate of files.slice(0, 7)) {
		const rec = await readJsonFile<DayPlanRecord>(
			join(daysDir, `${prevDate}.json`),
		);
		if (!rec) continue;
		const unfinished = (rec.items ?? []).filter(
			(it) => it.status === "todo" || it.status === "in_progress",
		);
		const tomorrowItems: PlanItem[] = (rec.tomorrow ?? [])
			.map((t) => t.trim())
			.filter(Boolean)
			.map((title, idx) => ({
				id: `tomorrow-${prevDate}-${idx}`,
				priority: "P1" as const,
				title,
				status: "todo" as const,
				source: `来自 ${prevDate} 明日待办`,
			}));
		const combined = [...unfinished, ...tomorrowItems];
		if (combined.length > 0) {
			return { fromDate: prevDate, items: combined };
		}
	}
	return { fromDate: null, items: [] };
}

const dayPathOf = (date: string) =>
	join(getPlanDataRoot(), "days", `${date}.json`);
const weekPathOf = (weekKey: string) =>
	join(getPlanDataRoot(), "weeks", `${weekKey}.json`);
const PLAN_KEYS = {
	day: { isValid: isValidDateKey, path: dayPathOf },
	week: { isValid: isValidWeekKey, path: weekPathOf },
	month: {
		isValid: isValidMonthKey,
		path: (month: string) => join(getPlanDataRoot(), "months", `${month}.json`),
	},
};
const isOpenItem = (item: PlanItem) =>
	item.status === "todo" || item.status === "in_progress";
const sameTitle = (a: string, b: string) =>
	a.trim().toLowerCase() === b.trim().toLowerCase();
const newId = (prefix: string) =>
	`${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function addDays(date: string, days: number): string {
	const [y, m, d] = date.split("-").map(Number);
	return formatDateUTC(
		new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + days)),
	);
}

/** Saved days before `date`, newest first. */
async function readPreviousDays(
	date: string,
	count = 10,
): Promise<DayPlanRecord[]> {
	let dates: string[] = [];
	try {
		dates = (await readdir(join(getPlanDataRoot(), "days")))
			.filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
			.map((f) => f.replace(/\.json$/, ""))
			.filter((d) => d < date)
			.sort()
			.reverse()
			.slice(0, count);
	} catch {
		return [];
	}
	const days = await Promise.all(
		dates.map((d) => readJsonFile<DayPlanRecord>(dayPathOf(d))),
	);
	return days.filter((day): day is DayPlanRecord => day !== null);
}

/** A week not planned yet starts with the open goals of the last planned one. */
async function readWeekWithCarry(weekKey: string): Promise<WeekPlanRecord> {
	const week = await readJsonFile<WeekPlanRecord>(weekPathOf(weekKey));
	if (week) return week;
	const { startDate } = getWeekBounds(weekKey);
	for (let back = 1; back <= 4; back += 1) {
		const previousKey = getIsoWeekKey(addDays(startDate, -7 * back));
		const previous = await readJsonFile<WeekPlanRecord>(
			weekPathOf(previousKey),
		);
		if (!previous) continue;
		return {
			...emptyWeekRecord(weekKey),
			items: previous.items.filter(isOpenItem),
		};
	}
	return emptyWeekRecord(weekKey);
}

/** Applies a link change to the goal's copies: that week's, and each day from `from` on. */
async function changeGoalCopies(
	goal: PlanItem,
	from: string,
	change: LinkChange,
): Promise<void> {
	const days = await readdir(join(getPlanDataRoot(), "days")).catch(() => []);
	const dates = days
		.map((file) => file.replace(/\.json$/, ""))
		.filter((date) => isValidDateKey(date) && date >= from);
	const weekKey = getIsoWeekKey(from);
	const copies: [string, DayPlanRecord | WeekPlanRecord | null][] = [
		[weekPathOf(weekKey), await readWeekWithCarry(weekKey)],
	];
	for (const date of dates)
		copies.push([dayPathOf(date), await readJsonFile(dayPathOf(date))]);
	for (const [path, record] of copies) {
		if (!record) continue;
		const items = record.items.map((item) =>
			isSameGoal(item, goal) ? change(item) : item,
		);
		if (items.every((item, index) => item === record.items[index])) continue;
		await writeJsonAtomic(path, {
			...record,
			items,
			updatedAt: new Date().toISOString(),
		});
	}
}

function withWeekGoals(
	week: WeekPlanRecord,
	items: PlanItem[],
): WeekPlanRecord {
	const added = items.filter(
		(item) =>
			!week.items.some(
				(goal) =>
					goal.status !== "dropped" && sameTitle(goal.title, item.title),
			),
	);
	return {
		...week,
		items: [...week.items, ...added],
		updatedAt: new Date().toISOString(),
	};
}

async function readActivity(date: string): Promise<DayActivity> {
	const activity = await readSynced<{ days?: Record<string, DayActivity> }>(
		"plan-activity",
		{},
	);
	return activity.days?.[date] ?? {};
}

/** Keeps the day's review in the growth log, `log/YYYY-MM.md` beside the plan. */
async function writeReviewLog(date: string, review: string): Promise<void> {
	const path = join(resolveEvolvingDir(), "log", `${date.slice(0, 7)}.md`);
	try {
		const text = await readFile(path, "utf-8").catch(() => null);
		const next = withDayReview(text, date, review);
		if (next === (text ?? "")) return;
		await mkdir(join(path, ".."), { recursive: true });
		const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
		await writeFile(tmp, next, "utf-8");
		await rename(tmp, path);
	} catch (error) {
		console.warn("[daily-plan] growth log not written", error);
	}
}

function formatPlanTextForLark(items: PlanItem[]): string {
	const active = items.filter((it) => it.status !== "dropped");
	const lines: string[] = [];
	for (const prio of ["P0", "P1", "P2"] as const) {
		const group = active.filter((it) => it.priority === prio);
		if (group.length === 0) continue;
		lines.push(prio);
		for (const it of group) {
			const note = it.notes?.trim() ? `：${it.notes.trim()}` : "";
			lines.push(`- ${it.title.trim()}${note}`);
			for (const sub of it.subtasks ?? []) {
				if (sub.title.trim()) {
					lines.push(`  - ${sub.title.trim()}`);
				}
			}
		}
	}
	return lines.join("\n").trim();
}

function formatReviewTextForLark(day: DayPlanRecord): string {
	if (day.reviewNote.trim()) {
		return day.reviewNote.trim();
	}
	const lines: string[] = [];
	const icon = (s: PlanItemStatus) =>
		s === "done" ? "✅" : s === "in_progress" ? "⏳" : "❌";
	for (const prio of ["P0", "P1", "P2"] as const) {
		const group = day.items.filter(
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
	if (day.unplanned.length > 0) {
		lines.push("计划外");
		for (const u of day.unplanned) {
			const mark = u.status === "done" ? "✅" : "⏳";
			lines.push(`- ${mark} ${u.title.trim()}`);
		}
	}
	if (day.tomorrow.filter((t) => t.trim()).length > 0) {
		lines.push("明天");
		for (const t of day.tomorrow) {
			if (t.trim()) lines.push(`- ${t.trim()}`);
		}
	}
	return lines.join("\n").trim();
}

async function syncToLarkDoc(params: {
	date: string;
	col: "plan" | "review";
	text: string;
	rowText?: string | null;
	mode?: "append" | "replace" | null;
}): Promise<{
	ok: boolean;
	status: string;
	url?: string;
	current?: string;
	message?: string;
}> {
	const dpDir = join(resolveEvolvingDir(), "tools", "daily-plan");
	if (!existsSync(join(dpDir, "dp.py"))) {
		return {
			ok: false,
			status: "error",
			message: `未找到同步脚本 ${dpDir}/dp.py`,
		};
	}

	const pyScript = `
import json, sys
sys.path.insert(0, sys.argv[1])
import dp

payload = json.loads(sys.stdin.read())
day = dp.parse_day(payload["date"])
res = dp.write_cell(
    day,
    payload["text"],
    col=payload.get("col", "plan"),
    row_text=payload.get("rowText") or None,
    mode=payload.get("mode") or None,
    dry_run=False,
)
out = {
    "ok": res.get("status") in ("written", "same"),
    "status": res.get("status", "error"),
    "url": res.get("url"),
    "current": res.get("current"),
    "message": res.get("message"),
}
print(json.dumps(out, ensure_ascii=False))
`;

	const env = {
		...process.env,
		PATH: `${process.env.HOME || "/home/paradev"}/.npm-global/bin:${process.env.HOME || "/home/paradev"}/.local/bin:/usr/local/bin:/usr/bin:/bin`,
	};

	return new Promise((resolve) => {
		const child = execFile(
			"python3",
			["-c", pyScript, dpDir],
			{ env, timeout: 45_000, maxBuffer: 4 * 1024 * 1024 },
			(err, stdout, stderr) => {
				if (stdout.trim()) {
					const lastLine = stdout.trim().split("\n").pop() ?? "";
					try {
						resolve(JSON.parse(lastLine));
						return;
					} catch {
						// fall through
					}
				}
				resolve({
					ok: false,
					status: "error",
					message: stderr?.trim() || err?.message || "调用 dp.py 同步飞书失败",
				});
			},
		);
		child.stdin?.end(JSON.stringify(params));
	});
}

export async function GET(req: NextRequest) {
	const refused = await refuseSignedOut(req);
	if (refused) return refused;
	const { searchParams } = req.nextUrl;
	const view = searchParams.get("view") || "day";

	if (view === "recurring") {
		const rules = await readRecurringRules();
		return NextResponse.json({ rules, today: todayBeijing() });
	}

	if (view === "month") {
		const rawMonth = searchParams.get("month") || todayBeijing().slice(0, 7);
		if (!isValidMonthKey(rawMonth)) {
			return NextResponse.json(
				{ error: "Invalid month format (expected YYYY-MM)" },
				{ status: 400 },
			);
		}
		const monthPath = join(getPlanDataRoot(), "months", `${rawMonth}.json`);
		const monthPlan =
			(await readJsonFile<MonthPlanRecord>(monthPath)) ??
			emptyMonthRecord(rawMonth);
		const dates = getMonthDates(rawMonth);
		const daysDir = join(getPlanDataRoot(), "days");
		const days = await Promise.all(
			dates.map(async (date) => {
				const rec = await readJsonFile<DayPlanRecord>(
					join(daysDir, `${date}.json`),
				);
				const items = (rec?.items ?? []).filter(
					(it) => it.status !== "dropped",
				);
				return {
					date,
					total: items.length,
					done: items.filter((it) => it.status === "done").length,
					inProgress: items.filter((it) => it.status === "in_progress").length,
					todo: items.filter((it) => it.status === "todo").length,
					hasReview: Boolean(rec?.reviewNote?.trim()),
					items,
					unplannedCount: rec?.unplanned?.length ?? 0,
				};
			}),
		);
		return NextResponse.json({
			monthPlan,
			days,
			today: todayBeijing(),
		});
	}

	if (view === "week") {
		const rawWeek = searchParams.get("week") || getIsoWeekKey(todayBeijing());
		if (!isValidWeekKey(rawWeek)) {
			return NextResponse.json(
				{ error: "Invalid week format (expected YYYY-Www)" },
				{ status: 400 },
			);
		}
		const week = await readWeekWithCarry(rawWeek);
		const { dates } = getWeekBounds(rawWeek);
		const daysDir = join(getPlanDataRoot(), "days");
		const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
		const dailySummaries = await Promise.all(
			dates.map(async (date, idx) => {
				const rec =
					(await readJsonFile<DayPlanRecord>(join(daysDir, `${date}.json`))) ??
					emptyDayRecord(date);
				const items = rec.items ?? [];
				const active = items.filter((it) => it.status !== "dropped");
				return {
					date,
					weekday: weekdays[idx] ?? "",
					total: active.length,
					done: active.filter((it) => it.status === "done").length,
					inProgress: active.filter((it) => it.status === "in_progress").length,
					todo: active.filter((it) => it.status === "todo").length,
					reviewNote: rec.reviewNote ?? "",
					items: active,
					unplanned: rec.unplanned ?? [],
					record: rec,
				};
			}),
		);
		return NextResponse.json({
			week,
			dailySummaries,
			today: todayBeijing(),
		});
	}

	const rawDate = searchParams.get("date") || todayBeijing();
	if (!isValidDateKey(rawDate)) {
		return NextResponse.json(
			{ error: "Invalid date format (expected YYYY-MM-DD)" },
			{ status: 400 },
		);
	}
	const dayPath = join(getPlanDataRoot(), "days", `${rawDate}.json`);
	const day =
		(await readJsonFile<DayPlanRecord>(dayPath)) ?? emptyDayRecord(rawDate);
	const carryOver = await findCarryOverItems(rawDate);
	const weekKey = getIsoWeekKey(rawDate);
	const projects = (await readWeekWithCarry(weekKey)).items.filter(
		(item) => item.status !== "dropped",
	);
	const dayItems = day.items.filter((item) => item.status !== "dropped");
	const activity = planDayActivity(
		[...dayItems, ...projects],
		await readActivity(rawDate),
	);
	const previous = await readPreviousDays(rawDate);
	return NextResponse.json({
		day,
		carryOver,
		today: todayBeijing(),
		weekKey,
		projects,
		activity,
		reviewDraft: reviewDraft(dayItems, projects, activity),
		longRunning: dayItems
			.filter(
				(item) =>
					isOpenItem(item) &&
					1 + daysOnPlan(item.title, previous) >= LONG_RUNNING_DAYS,
			)
			.map((item) => item.id),
	});
}

export async function PUT(req: NextRequest) {
	const refused = await refuseSignedOut(req);
	if (refused) return refused;
	const body = (await req.json().catch(() => null)) as
		| { view: "day"; day: DayPlanRecord }
		| { view: "week"; week: WeekPlanRecord }
		| { view: "month"; month: MonthPlanRecord }
		| null;

	if (!body) {
		return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
	}

	const nowIso = new Date().toISOString();

	if (body.view === "month") {
		if (!body.month || !isValidMonthKey(body.month.month)) {
			return NextResponse.json(
				{ error: "Invalid month record" },
				{ status: 400 },
			);
		}
		const saved: MonthPlanRecord = {
			...body.month,
			updatedAt: nowIso,
		};
		const monthPath = join(getPlanDataRoot(), "months", `${saved.month}.json`);
		await writeJsonAtomic(monthPath, saved);
		return NextResponse.json({ ok: true, month: saved });
	}

	if (body.view === "week") {
		if (!body.week || !isValidWeekKey(body.week.weekKey)) {
			return NextResponse.json(
				{ error: "Invalid week record" },
				{ status: 400 },
			);
		}
		const saved: WeekPlanRecord = {
			...body.week,
			updatedAt: nowIso,
		};
		const weekPath = join(getPlanDataRoot(), "weeks", `${saved.weekKey}.json`);
		await writeJsonAtomic(weekPath, saved);
		return NextResponse.json({ ok: true, week: saved });
	}

	if (!body.day || !isValidDateKey(body.day.date)) {
		return NextResponse.json({ error: "Invalid day record" }, { status: 400 });
	}
	const saved: DayPlanRecord = {
		...body.day,
		updatedAt: nowIso,
	};
	const dayPath = join(getPlanDataRoot(), "days", `${saved.date}.json`);
	const before = await readJsonFile<DayPlanRecord>(dayPath);
	await writeJsonAtomic(dayPath, saved);
	if ((before?.reviewNote ?? "") !== (saved.reviewNote ?? ""))
		await writeReviewLog(saved.date, saved.reviewNote ?? "");
	return NextResponse.json({ ok: true, day: saved });
}

export async function POST(req: NextRequest) {
	const refused = await refuseSignedOut(req);
	if (refused) return refused;
	const body = (await req.json().catch(() => null)) as {
		action?: string;
		view?: "day" | "week" | "month";
		key?: string;
		date?: string;
		fromDate?: string;
		toDate?: string;
		weekKey?: string;
		col?: "plan" | "review";
		mode?: "append" | "replace" | null;
		text?: string;
		item?: PlanItem;
		itemId?: string;
		workspace?: PlanWorkspaceLink;
		rule?: {
			priority?: PlanPriority;
			title?: string;
			notes?: string;
			frequency?: RecurringFrequency;
			startDate?: string;
			days?: number;
		};
		ruleId?: string;
		removeFuture?: boolean;
		itemIds?: string[];
		done?: string[];
		learned?: string;
		next?: string;
		status?: PlanItemStatus;
	} | null;

	if (!body?.action) {
		return NextResponse.json({ error: "Missing action" }, { status: 400 });
	}

	if (body.action === "create-recurring") {
		const title = body.rule?.title?.trim();
		if (!title) {
			return NextResponse.json({ error: "Missing title" }, { status: 400 });
		}
		const priority: PlanPriority =
			body.rule?.priority === "P0" ||
			body.rule?.priority === "P1" ||
			body.rule?.priority === "P2"
				? body.rule.priority
				: "P1";
		const startDate =
			body.rule?.startDate && isValidDateKey(body.rule.startDate)
				? body.rule.startDate
				: todayBeijing();
		const { rule, dates } = newRecurringRule({
			priority,
			title,
			notes: body.rule?.notes?.trim() || undefined,
			frequency: parseFrequency(body.rule?.frequency),
			startDate,
			days: body.rule?.days,
		});
		const rules = await readRecurringRules();
		await writeRecurringRules([rule, ...rules]);
		const createdCount = await placeRecurring(rule, dates, {});

		return NextResponse.json({
			ok: true,
			rule,
			createdCount,
			totalDays: dates.length,
		});
	}

	if (body.action === "make-recurring") {
		const date =
			body.date && isValidDateKey(body.date) ? body.date : todayBeijing();
		const day = await readJsonFile<DayPlanRecord>(dayPathOf(date));
		const goal = day?.items.find((item) => item.id === body.itemId);
		if (!day || !goal) {
			return NextResponse.json({ error: "Unknown goal" }, { status: 404 });
		}
		if (goal.recurringId) {
			return NextResponse.json({ error: "Already recurring" }, { status: 409 });
		}
		const { rule, dates } = newRecurringRule({
			priority: goal.priority,
			title: goal.title.trim(),
			notes: goal.notes?.trim() || undefined,
			frequency: parseFrequency(body.rule?.frequency),
			startDate: date,
			days: body.rule?.days,
		});
		const rules = await readRecurringRules();
		await writeRecurringRules([rule, ...rules]);
		const savedDay: DayPlanRecord = {
			...day,
			items: day.items.map((item) =>
				item.id === goal.id
					? {
							...item,
							recurringId: rule.id,
							source: recurringLabel(rule.frequency),
						}
					: item,
			),
			updatedAt: new Date().toISOString(),
		};
		await writeJsonAtomic(dayPathOf(date), savedDay);
		const createdCount = await placeRecurring(rule, dates, {
			workspaces: goal.workspaces,
			groups: goal.groups,
			workspaceId: goal.workspaceId,
			workspaceName: goal.workspaceName,
			projectName: goal.projectName,
		});

		return NextResponse.json({
			ok: true,
			rule,
			day: savedDay,
			createdCount,
			totalDays: dates.length,
		});
	}

	if (body.action === "delete-recurring") {
		const ruleId = body.ruleId?.trim();
		if (!ruleId) {
			return NextResponse.json({ error: "Missing ruleId" }, { status: 400 });
		}
		const rules = await readRecurringRules();
		const targetRule = rules.find((r) => r.id === ruleId);
		const remaining = rules.filter((r) => r.id !== ruleId);
		await writeRecurringRules(remaining);

		let removedCount = 0;
		if (body.removeFuture !== false) {
			const today = todayBeijing();
			const daysDir = join(getPlanDataRoot(), "days");
			try {
				const files = (await readdir(daysDir)).filter((f) =>
					/^\d{4}-\d{2}-\d{2}\.json$/.test(f),
				);
				const nowIso = new Date().toISOString();
				for (const fn of files) {
					const ds = fn.replace(/\.json$/, "");
					if (ds < today) continue;
					const dayPath = join(daysDir, fn);
					const rec = await readJsonFile<DayPlanRecord>(dayPath);
					if (!rec) continue;
					const nextItems = rec.items.filter((it) => {
						if (
							it.recurringId !== ruleId ||
							!it.id.startsWith(`recitem-${ruleId}-`)
						) {
							return true;
						}
						// Keep already completed or in-progress items; remove untouched future todos
						if (it.status === "done" || it.status === "in_progress") {
							return true;
						}
						removedCount += 1;
						return false;
					});
					if (nextItems.length !== rec.items.length) {
						await writeJsonAtomic(dayPath, {
							...rec,
							items: nextItems,
							updatedAt: nowIso,
						});
					}
				}
			} catch {
				// ignore if daysDir doesn't exist
			}
		}

		return NextResponse.json({
			ok: true,
			rule: targetRule ?? null,
			removedCount,
		});
	}

	if (body.action === "link-workspace" || body.action === "unlink-workspace") {
		const { itemId, workspace } = body;
		const view = body.view || "day";
		const key = body.key || body.date || "";
		if (!key || !itemId || !workspace?.id) {
			return NextResponse.json(
				{ error: "Missing key, itemId or workspace" },
				{ status: 400 },
			);
		}
		if (!PLAN_KEYS[view].isValid(key)) {
			return NextResponse.json({ error: "Invalid key" }, { status: 400 });
		}
		const linking = body.action === "link-workspace";
		const change = linking
			? linkWorkspace({
					id: workspace.id,
					name: workspace.name || "新建工作区",
				})
			: unlinkWorkspace(workspace.id);
		const filePath = PLAN_KEYS[view].path(key);
		const record =
			view === "week"
				? await readWeekWithCarry(key)
				: await readJsonFile<DayPlanRecord | MonthPlanRecord>(filePath);
		const goal = record?.items.find((item) => item.id === itemId);
		if (!record || !goal) {
			return NextResponse.json({ error: "Unknown goal" }, { status: 404 });
		}
		const saved = {
			...record,
			items: record.items.map((item) => {
				if (item.id !== itemId) return item;
				const next = change(item);
				return linking && next.status === "todo"
					? { ...next, status: "in_progress" as const }
					: next;
			}),
			updatedAt: new Date().toISOString(),
		};
		await writeJsonAtomic(filePath, saved);
		if (view !== "month") {
			const from =
				view === "week"
					? [getWeekBounds(key).startDate, todayBeijing()].sort()[1]
					: key;
			await changeGoalCopies(goal, from ?? key, change);
		}
		return NextResponse.json({ ok: true, record: saved });
	}

	if (
		body.action === "carry-over" ||
		body.action === "promote-to-week" ||
		body.action === "pick-today" ||
		body.action === "write-review" ||
		body.action === "set-status"
	) {
		const date =
			body.date && isValidDateKey(body.date) ? body.date : todayBeijing();
		const day =
			(await readJsonFile<DayPlanRecord>(dayPathOf(date))) ??
			emptyDayRecord(date);
		const weekKey = getIsoWeekKey(date);
		const week = await readWeekWithCarry(weekKey);
		const nowIso = new Date().toISOString();
		const save = async (
			nextDay: DayPlanRecord,
			nextWeek: WeekPlanRecord | null,
		) => {
			const savedDay = { ...nextDay, updatedAt: nowIso };
			await writeJsonAtomic(dayPathOf(date), savedDay);
			if (nextWeek) await writeJsonAtomic(weekPathOf(weekKey), nextWeek);
			return NextResponse.json({
				ok: true,
				day: savedDay,
				projects: (nextWeek ?? week).items.filter(
					(item) => item.status !== "dropped",
				),
			});
		};

		if (body.action === "set-status") {
			const { itemId, status } = body;
			if (!itemId || !status || !PLAN_STATUSES.includes(status)) {
				return NextResponse.json({ error: "Bad status" }, { status: 400 });
			}
			const withStatus = (items: PlanItem[]) =>
				items.map((item) => (item.id === itemId ? { ...item, status } : item));
			if (day.items.some((item) => item.id === itemId)) {
				return save({ ...day, items: withStatus(day.items) }, null);
			}
			if (week.items.some((item) => item.id === itemId)) {
				return save(day, { ...week, items: withStatus(week.items) });
			}
			return NextResponse.json({ error: "Unknown goal" }, { status: 404 });
		}

		if (body.action === "write-review") {
			const reviewNote = formatReview({
				done: body.done ?? [],
				learned: body.learned,
				next: body.next,
			});
			const response = await save({ ...day, reviewNote }, null);
			await writeReviewLog(date, reviewNote);
			return response;
		}

		if (body.action === "pick-today") {
			const goal = week.items.find((item) => item.id === body.itemId);
			if (!goal) {
				return NextResponse.json({ error: "Unknown goal" }, { status: 404 });
			}
			if (
				day.items.some(
					(item) =>
						item.status !== "dropped" && sameTitle(item.title, goal.title),
				)
			) {
				return save(day, null);
			}
			const workspaces = goal.workspaces ?? [];
			return save(
				{
					...day,
					items: [
						...day.items,
						{
							id: newId("pick"),
							priority: goal.priority,
							title: goal.title,
							status: "todo",
							subtasks: [],
							workspaces,
							groups: goal.groups,
							workspaceId: goal.workspaceId ?? workspaces[0]?.id ?? null,
							workspaceName: goal.workspaceName ?? workspaces[0]?.name ?? null,
							projectName: goal.projectName ?? null,
							source: "本周核心目标",
						},
					],
				},
				null,
			);
		}

		if (body.action === "promote-to-week") {
			const ids = new Set(body.itemIds ?? []);
			return save(
				{ ...day, items: day.items.filter((item) => !ids.has(item.id)) },
				withWeekGoals(
					week,
					day.items.filter((item) => ids.has(item.id)),
				),
			);
		}

		const carry = await findCarryOverItems(date);
		const previous = await readPreviousDays(date);
		const projectsToAdd = carry.items.filter(
			(item) => daysOnPlan(item.title, previous) >= LONG_RUNNING_DAYS,
		);
		const steps = carry.items
			.filter(
				(item) =>
					!projectsToAdd.includes(item) &&
					!day.items.some((existing) => sameTitle(existing.title, item.title)),
			)
			.map((item) => ({
				...item,
				id: newId("carry"),
				status: item.status === "in_progress" ? item.status : ("todo" as const),
				source: item.source ?? `顺延自 ${carry.fromDate}`,
			}));
		return save(
			{ ...day, items: [...day.items, ...steps] },
			projectsToAdd.length > 0 ? withWeekGoals(week, projectsToAdd) : null,
		);
	}

	if (body.action === "carry-to-next-day") {
		const fromDate = body.fromDate || body.date || todayBeijing();
		if (!isValidDateKey(fromDate) || !body.item?.title?.trim()) {
			return NextResponse.json(
				{ error: "Invalid fromDate or item" },
				{ status: 400 },
			);
		}
		const [y, m, d] = fromDate.split("-").map(Number);
		const nextDt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + 1));
		const toDate =
			body.toDate && isValidDateKey(body.toDate)
				? body.toDate
				: formatDateUTC(nextDt);

		const toPath = join(getPlanDataRoot(), "days", `${toDate}.json`);
		const targetDay =
			(await readJsonFile<DayPlanRecord>(toPath)) ?? emptyDayRecord(toDate);

		const normalizedTitle = body.item.title.trim().toLowerCase();
		const exists = targetDay.items.some(
			(it) =>
				it.status !== "dropped" &&
				it.title.trim().toLowerCase() === normalizedTitle,
		);
		if (exists) {
			return NextResponse.json({
				ok: true,
				alreadyExists: true,
				toDate,
				day: targetDay,
			});
		}

		const nowIso = new Date().toISOString();
		const existingLinks: PlanWorkspaceLink[] = [
			...(body.item.workspaces ?? []),
		];
		if (
			body.item.workspaceId &&
			!existingLinks.some((w) => w.id === body.item?.workspaceId)
		) {
			existingLinks.push({
				id: body.item.workspaceId,
				name: body.item.workspaceName || "已关联工作区",
			});
		}
		const isDone = body.item.status === "done";
		const carriedItem: PlanItem = {
			id: `cont-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
			priority: body.item.priority,
			title: body.item.title.trim(),
			notes: body.item.notes,
			status: isDone ? "todo" : body.item.status,
			subtasks: (body.item.subtasks ?? []).map((s, idx) => ({
				id: `sub-${Date.now().toString(36)}-${idx}`,
				title: s.title,
				done: isDone ? false : s.done,
			})),
			workspaces: existingLinks,
			groups: body.item.groups ? [...body.item.groups] : undefined,
			workspaceId: existingLinks[0]?.id ?? null,
			workspaceName: existingLinks[0]?.name ?? null,
			projectName: body.item.projectName ?? null,
			source: `延续自 ${fromDate}`,
			recurringId: body.item.recurringId ?? null,
		};

		const saved: DayPlanRecord = {
			...targetDay,
			items: [...targetDay.items, carriedItem],
			updatedAt: nowIso,
		};
		await writeJsonAtomic(toPath, saved);
		return NextResponse.json({
			ok: true,
			alreadyExists: false,
			toDate,
			day: saved,
		});
	}

	if (body.action === "sync-lark") {
		const col = body.col === "review" ? "review" : "plan";
		if (body.view === "week") {
			const weekKey = body.weekKey || getIsoWeekKey(todayBeijing());
			if (!isValidWeekKey(weekKey)) {
				return NextResponse.json({ error: "Invalid weekKey" }, { status: 400 });
			}
			const weekPath = join(getPlanDataRoot(), "weeks", `${weekKey}.json`);
			const week =
				(await readJsonFile<WeekPlanRecord>(weekPath)) ??
				emptyWeekRecord(weekKey);
			const text =
				body.text?.trim() ||
				(col === "plan"
					? formatPlanTextForLark(week.items)
					: week.reviewNote.trim());
			if (!text) {
				return NextResponse.json({
					ok: false,
					status: "error",
					message: "当前内容为空，无需同步",
				});
			}
			const result = await syncToLarkDoc({
				date: week.startDate,
				col,
				rowText: `${week.startDate.slice(5).replace("-", ".")}-${week.endDate.slice(5).replace("-", ".")}`,
				text,
				mode: body.mode ?? null,
			});
			if (result.ok) {
				const nowIso = new Date().toISOString();
				const updated: WeekPlanRecord = {
					...week,
					syncedPlanAt: col === "plan" ? nowIso : week.syncedPlanAt,
					syncedReviewAt: col === "review" ? nowIso : week.syncedReviewAt,
					syncedDocUrl: result.url ?? week.syncedDocUrl,
					updatedAt: nowIso,
				};
				await writeJsonAtomic(weekPath, updated);
			}
			return NextResponse.json(result);
		}

		const date = body.date || todayBeijing();
		if (!isValidDateKey(date)) {
			return NextResponse.json({ error: "Invalid date" }, { status: 400 });
		}
		const dayPath = join(getPlanDataRoot(), "days", `${date}.json`);
		const day =
			(await readJsonFile<DayPlanRecord>(dayPath)) ?? emptyDayRecord(date);
		const text =
			body.text?.trim() ||
			(col === "plan"
				? formatPlanTextForLark(day.items)
				: formatReviewTextForLark(day));
		if (!text) {
			return NextResponse.json({
				ok: false,
				status: "error",
				message: "当前内容为空，无需同步",
			});
		}
		const result = await syncToLarkDoc({
			date,
			col,
			text,
			mode: body.mode ?? null,
		});
		if (result.ok) {
			const nowIso = new Date().toISOString();
			const updated: DayPlanRecord = {
				...day,
				syncedPlanAt: col === "plan" ? nowIso : day.syncedPlanAt,
				syncedReviewAt: col === "review" ? nowIso : day.syncedReviewAt,
				syncedDocUrl: result.url ?? day.syncedDocUrl,
				updatedAt: nowIso,
			};
			await writeJsonAtomic(dayPath, updated);
		}
		return NextResponse.json(result);
	}

	return NextResponse.json(
		{ error: `Unknown action: ${body.action}` },
		{ status: 400 },
	);
}
