import type { PlanSessionLine } from "./types";

const SHOWN = 2;

/** What a goal's workspaces ran on the day, under the goal. */
export function GoalActivity({
	sessions,
	isToday,
}: {
	sessions: PlanSessionLine[];
	isToday: boolean;
}) {
	const titles = [...new Set(sessions.map((session) => session.title))];
	const running = sessions.some((session) => session.running);
	return (
		<div
			className="mt-0.5 truncate text-xs text-emerald-700 dark:text-emerald-400"
			title={sessions
				.map((session) => `${session.workspace} · ${session.title}`)
				.join("\n")}
		>
			{running ? "正在推进" : isToday ? "今天有推进" : "当天有推进"} ·{" "}
			{titles.slice(0, SHOWN).join("、")}
			{titles.length > SHOWN ? ` 等 ${titles.length} 个会话` : ""}
		</div>
	);
}
