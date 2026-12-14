import { Text } from "@/components/ui/text";
import type { SessionLine } from "@/lib/daily-plan";

const SHOWN = 2;

/** 「今天有推进」 and what ran, under a goal whose workspaces had agents at work today. */
export function GoalActivityLine({ sessions }: { sessions?: SessionLine[] }) {
	if (!sessions || sessions.length === 0) return null;
	const running = sessions.some((session) => session.running);
	const titles = [...new Set(sessions.map((session) => session.title))];
	return (
		<Text className="mt-0.5 text-xs text-emerald-600" numberOfLines={2}>
			{running ? "正在推进" : "今天有推进"} ·{" "}
			{titles.slice(0, SHOWN).join("、")}
			{titles.length > SHOWN ? ` 等 ${titles.length} 个会话` : ""}
		</Text>
	);
}
