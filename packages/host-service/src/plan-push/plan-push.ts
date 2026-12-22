import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
	type Card,
	clipMarkdown,
	config,
	escapeCardMarkup,
	type FeishuConfig,
	send,
} from "../feishu-notify/feishu-notify";
import { planDate } from "../plan-activity";

/** The parts of the devbox API's day plan (`/api/daily-plan?view=day`) the cards read. */
export interface PlanDaySummary {
	day: { items: PlanGoal[]; reviewNote: string };
	projects: PlanGoal[];
	reviewDraft: string[];
}

interface PlanGoal {
	title: string;
	status: string;
}

type Kind = "morning" | "evening";

const DEFAULT_TIME: Record<Kind, string> = {
	morning: "09:30",
	evening: "21:00",
};
const MORNING_UNTIL = "12:00";
const FOCUS = 3;
const TICK_MS = 60_000;
const SENT_FILE = join(homedir(), ".paradev", "synced", "plan-push.json");

/** Beijing "HH:MM". */
export function planClock(at: number): string {
	return new Date(at + 8 * 3_600_000).toISOString().slice(11, 16);
}

/** The cards due at `at`: each once a day, from its time on; the morning one only until noon. */
export function dueCards(
	at: number,
	settings: Pick<FeishuConfig, "planMorning" | "planEvening">,
	sent: Partial<Record<Kind, string>>,
): Kind[] {
	const date = planDate(at);
	const clock = planClock(at);
	return (["morning", "evening"] as const).filter((kind) => {
		const set =
			kind === "morning" ? settings.planMorning : settings.planEvening;
		const time = set === undefined ? DEFAULT_TIME[kind] : set;
		if (!time || !/^\d{2}:\d{2}$/.test(time)) return false;
		if (sent[kind] === date || clock < time) return false;
		return kind === "evening" || clock < MORNING_UNTIL;
	});
}

const open = (goal: PlanGoal) =>
	goal.status !== "done" && goal.status !== "dropped";

const list = (goals: PlanGoal[]) =>
	escapeCardMarkup(goals.map((goal) => `- ${goal.title}`).join("\n"));

export function morningCard(summary: PlanDaySummary): Card | null {
	const today = summary.day.items.filter(open);
	if (today.length >= FOCUS) return null;
	const projects = summary.projects.filter(open);
	return {
		title: `今天推进哪 ${FOCUS} 个？`,
		template: "blue",
		lines: [
			today.length > 0
				? `**已排**：${escapeCardMarkup(today.map((goal) => goal.title).join("、"))}`
				: "",
			projects.length > 0
				? "**本周核心目标**"
				: "还没有本周核心目标，打开计划排一下。",
		].filter(Boolean),
		body: projects.length > 0 ? list(projects) : undefined,
		link: "paradev://plan?focus=pick",
	};
}

export function eveningCard(summary: PlanDaySummary): Card | null {
	if (summary.day.reviewNote.trim() || summary.reviewDraft.length === 0)
		return null;
	return {
		title: "今天的复盘草稿",
		template: "blue",
		lines: ["补一句学到了或下次改进就行。"],
		body: escapeCardMarkup(clipMarkdown(summary.reviewDraft.join("\n"), 1500)),
		link: "paradev://plan?focus=review",
	};
}

function readSent(): Partial<Record<Kind, string>> {
	try {
		return JSON.parse(readFileSync(SENT_FILE, "utf-8"));
	} catch {
		return {};
	}
}

function writeSent(sent: Partial<Record<Kind, string>>) {
	mkdirSync(join(SENT_FILE, ".."), { recursive: true });
	const tmp = `${SENT_FILE}.${process.pid}.tmp`;
	writeFileSync(tmp, JSON.stringify(sent));
	renameSync(tmp, SENT_FILE);
}

let busy = false;

type AuthHeaders = () => Promise<Record<string, string>>;

async function tick(apiUrl: string, authHeaders: AuthHeaders) {
	const settings = config();
	if (!settings || busy) return;
	const now = Date.now();
	const sent = readSent();
	const due = dueCards(now, settings, sent);
	if (due.length === 0) return;
	busy = true;
	try {
		const date = planDate(now);
		const res = await fetch(
			`${apiUrl.replace(/\/$/, "")}/api/daily-plan?view=day&date=${date}`,
			{ headers: await authHeaders() },
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const summary = (await res.json()) as PlanDaySummary;
		for (const kind of due) {
			const card =
				kind === "morning" ? morningCard(summary) : eveningCard(summary);
			if (card) send(settings, card);
			sent[kind] = date;
		}
		writeSent(sent);
	} catch (error) {
		console.warn("[plan-push] will retry", error);
	} finally {
		busy = false;
	}
}

/** The plan's morning and evening Feishu cards, when feishu-notify is set up. */
export function startPlanPush(apiUrl: string, authHeaders: AuthHeaders): void {
	setInterval(() => void tick(apiUrl, authHeaders), TICK_MS).unref();
}
