export function relativeTime(ms: number): string {
	const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
	if (s < 60) return "刚刚";
	if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
	if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
	const d = new Date(ms);
	return `${d.getMonth() + 1}月${d.getDate()}日`;
}

/** Why a room is paused, in the moderator's words. */
export const PAUSE_HINT: Record<string, string> = {
	research: "大家调研完了，有人在问你：补充信息后点「继续讨论」。",
	rounds: "设定的轮数讨论完了：可以再讨论几轮，或者请一位来总结。",
	converged: "议题都已一致，或者这一轮没人有新观点了：可以请一位来总结。",
	stopped: "已停止：可以继续讨论，或者请一位来总结。",
	waiting: "等你安排下一位发言。",
	error: "发言出错，讨论已暂停：可以在那条发言上重试，或者继续讨论。",
	restart: "主机重启过，讨论已暂停，点「继续讨论」就能接着讨论。",
	summary: "总结写好了，还可以接着讨论。",
};

export const COLORS = [
	"#0ea5e9",
	"#8b5cf6",
	"#f59e0b",
	"#10b981",
	"#f43f5e",
	"#6366f1",
	"#14b8a6",
	"#f97316",
];
