import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { type NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export type PlanPriority = "P0" | "P1" | "P2";
export type PlanItemStatus = "todo" | "in_progress" | "done" | "dropped";

export interface PlanSubtask {
	id: string;
	title: string;
	done: boolean;
}

export interface PlanWorkspaceLink {
	id: string;
	name: string;
}

export interface PlanItem {
	id: string;
	priority: PlanPriority;
	title: string;
	notes?: string;
	status: PlanItemStatus;
	subtasks?: PlanSubtask[];
	workspaces?: PlanWorkspaceLink[];
	workspaceId?: string | null;
	workspaceName?: string | null;
	projectName?: string | null;
	source?: string;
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
	const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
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
		dates.push(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
	}
	return dates;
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
					message:
						stderr?.trim() || err?.message || "调用 dp.py 同步飞书失败",
				});
			},
		);
		child.stdin?.end(JSON.stringify(params));
	});
}

export async function GET(req: NextRequest) {
	const { searchParams } = req.nextUrl;
	const view = searchParams.get("view") || "day";

	if (view === "month") {
		const rawMonth =
			searchParams.get("month") || todayBeijing().slice(0, 7);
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
					inProgress: items.filter((it) => it.status === "in_progress")
						.length,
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
		const rawWeek =
			searchParams.get("week") || getIsoWeekKey(todayBeijing());
		if (!isValidWeekKey(rawWeek)) {
			return NextResponse.json(
				{ error: "Invalid week format (expected YYYY-Www)" },
				{ status: 400 },
			);
		}
		const weekPath = join(getPlanDataRoot(), "weeks", `${rawWeek}.json`);
		const week =
			(await readJsonFile<WeekPlanRecord>(weekPath)) ??
			emptyWeekRecord(rawWeek);
		const { dates } = getWeekBounds(rawWeek);
		const daysDir = join(getPlanDataRoot(), "days");
		const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
		const dailySummaries = await Promise.all(
			dates.map(async (date, idx) => {
				const rec =
					(await readJsonFile<DayPlanRecord>(
						join(daysDir, `${date}.json`),
					)) ?? emptyDayRecord(date);
				const items = rec.items ?? [];
				const active = items.filter((it) => it.status !== "dropped");
				return {
					date,
					weekday: weekdays[idx] ?? "",
					total: active.length,
					done: active.filter((it) => it.status === "done").length,
					inProgress: active.filter((it) => it.status === "in_progress")
						.length,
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
	return NextResponse.json({
		day,
		carryOver,
		today: todayBeijing(),
		weekKey: getIsoWeekKey(rawDate),
	});
}

export async function PUT(req: NextRequest) {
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
		const monthPath = join(
			getPlanDataRoot(),
			"months",
			`${saved.month}.json`,
		);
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
		const weekPath = join(
			getPlanDataRoot(),
			"weeks",
			`${saved.weekKey}.json`,
		);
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
	await writeJsonAtomic(dayPath, saved);
	return NextResponse.json({ ok: true, day: saved });
}

export async function POST(req: NextRequest) {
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
	} | null;

	if (!body?.action) {
		return NextResponse.json({ error: "Missing action" }, { status: 400 });
	}

	if (body.action === "link-workspace") {
		const targetView = body.view || "day";
		const key = body.key || body.date || "";
		const itemId = body.itemId || "";
		const ws = body.workspace;
		if (!key || !itemId || !ws?.id) {
			return NextResponse.json(
				{ error: "Missing key, itemId or workspace" },
				{ status: 400 },
			);
		}
		const folder =
			targetView === "week"
				? "weeks"
				: targetView === "month"
					? "months"
					: "days";
		const validKey =
			targetView === "week"
				? isValidWeekKey(key)
				: targetView === "month"
					? isValidMonthKey(key)
					: isValidDateKey(key);
		if (!validKey) {
			return NextResponse.json({ error: "Invalid key" }, { status: 400 });
		}
		const filePath = join(getPlanDataRoot(), folder, `${key}.json`);
		const record = await readJsonFile<
			DayPlanRecord | WeekPlanRecord | MonthPlanRecord
		>(filePath);
		if (!record) {
			return NextResponse.json({ error: "Plan record not found" }, { status: 404 });
		}

		let found = false;
		const nextItems = record.items.map((it) => {
			if (it.id !== itemId) return it;
			found = true;
			const existing: PlanWorkspaceLink[] = [...(it.workspaces ?? [])];
			if (
				it.workspaceId &&
				!existing.some((entry) => entry.id === it.workspaceId)
			) {
				existing.push({
					id: it.workspaceId,
					name: it.workspaceName || "已关联工作区",
				});
			}
			if (!existing.some((entry) => entry.id === ws.id)) {
				existing.push({ id: ws.id, name: ws.name || "新建工作区" });
			}
			return {
				...it,
				workspaces: existing,
				workspaceId: existing[0]?.id ?? null,
				workspaceName: existing[0]?.name ?? null,
				status: it.status === "todo" ? ("in_progress" as const) : it.status,
			};
		});
		if (!found) {
			return NextResponse.json({ error: "Plan item not found" }, { status: 404 });
		}
		const saved = {
			...record,
			items: nextItems,
			updatedAt: new Date().toISOString(),
		};
		await writeJsonAtomic(filePath, saved);
		return NextResponse.json({ ok: true, record: saved });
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
		const carriedItem: PlanItem = {
			id: `cont-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
			priority: body.item.priority,
			title: body.item.title.trim(),
			notes: body.item.notes,
			status: body.item.status === "done" ? "todo" : body.item.status,
			subtasks: (body.item.subtasks ?? []).map((s, idx) => ({
				id: `sub-${Date.now().toString(36)}-${idx}`,
				title: s.title,
				done: s.done,
			})),
			workspaces: existingLinks,
			workspaceId: existingLinks[0]?.id ?? null,
			workspaceName: existingLinks[0]?.name ?? null,
			projectName: body.item.projectName ?? null,
			source: `延续自 ${fromDate}`,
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
				return NextResponse.json(
					{ error: "Invalid weekKey" },
					{ status: 400 },
				);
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
