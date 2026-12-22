import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { type NextRequest, NextResponse } from "next/server";
import { refuseUnknownWidget } from "@/lib/refuse-signed-out";
import { readSynced } from "@/lib/synced-json";

export const dynamic = "force-dynamic";

type State = "working" | "waiting" | "failed" | "idle";
type Status = {
	updatedAt: number;
	sessions: {
		id: string;
		workspaceId: string;
		workspace: string;
		state: State;
		at: number;
	}[];
};

// A working session reports on every tool use; one silent this long has
// most likely died without saying so.
const WORKING_STALE_MS = 30 * 60 * 1000;

/** Where the daily-plan route keeps its days (same resolution). */
function evolvingDir(): string {
	if (process.env.PARADEV_EVOLVING_DIR) return process.env.PARADEV_EVOLVING_DIR;
	if (existsSync("/data00/workspace/evolving"))
		return "/data00/workspace/evolving";
	return join(homedir(), "evolving");
}

/**
 * What the phone's home-screen widget shows: sessions working or waiting on
 * the devbox (from the host's agent-status file) and today's plan progress.
 */
export async function GET(req: NextRequest) {
	const refused = await refuseUnknownWidget(req);
	if (refused) return refused;
	const status = await readSynced<Status>("agent-status", {
		updatedAt: 0,
		sessions: [],
	});
	const now = Date.now();
	const live = status.sessions.filter(
		(s) =>
			s.state === "waiting" ||
			(s.state === "working" && now - s.at < WORKING_STALE_MS),
	);
	const order: Record<State, number> = {
		waiting: 0,
		working: 1,
		failed: 2,
		idle: 3,
	};
	live.sort((a, b) => order[a.state] - order[b.state] || b.at - a.at);

	// Today in Beijing, the day the plan pages use.
	const date = new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
	let plan: { date: string; done: number; total: number } | null = null;
	try {
		const day = JSON.parse(
			await readFile(
				join(evolvingDir(), "daily-plan", "days", `${date}.json`),
				"utf-8",
			),
		) as { items?: { status?: string }[] };
		const items = (day.items ?? []).filter((it) => it.status !== "dropped");
		plan = {
			date,
			done: items.filter((it) => it.status === "done").length,
			total: items.length,
		};
	} catch {
		plan = null;
	}

	return NextResponse.json({
		updatedAt: status.updatedAt,
		working: live.filter((s) => s.state === "working").length,
		waiting: live.filter((s) => s.state === "waiting").length,
		items: live.slice(0, 4).map((s) => ({
			workspaceId: s.workspaceId,
			workspace: s.workspace,
			state: s.state,
		})),
		plan,
	});
}
