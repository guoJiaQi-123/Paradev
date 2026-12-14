const START = "<!-- 计划与复盘 -->";
const END = "<!-- /计划与复盘 -->";
const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function weekdayOf(date: string): string {
	return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? "";
}

/**
 * The growth log (`log/YYYY-MM.md`, newest day on top) with the day's review
 * in it. The review sits between markers, so saving again replaces only it
 * and keeps what else was written under the day; an empty review removes it.
 */
export function withDayReview(
	text: string | null,
	date: string,
	review: string,
): string {
	const block = review.trim() ? `${START}\n${review.trim()}\n${END}` : "";
	const lines = (text ?? `# ${date.slice(0, 7)}\n`).split("\n");
	const head = lines.findIndex((line) => line.startsWith(`## ${date}`));
	if (head === -1) {
		if (!block) return text ?? "";
		const firstDay = lines.findIndex((line) => line.startsWith("## "));
		const at = firstDay === -1 ? lines.length : firstDay;
		const entry = [`## ${date} ${weekdayOf(date)}`, "", block, ""];
		const before = lines.slice(0, at);
		while (before.length > 0 && before[before.length - 1] === "") before.pop();
		return [...before, "", ...entry, ...lines.slice(at)].join("\n");
	}
	const next = lines.findIndex((line, i) => i > head && line.startsWith("## "));
	const end = next === -1 ? lines.length : next;
	const entry = lines.slice(head, end).join("\n");
	const marked = new RegExp(`\\n*${START}[\\s\\S]*?${END}\\n*`);
	const kept = entry.replace(marked, "\n").trimEnd();
	const updated = block ? `${kept}\n\n${block}\n` : `${kept}\n`;
	return [
		...lines.slice(0, head),
		...updated.split("\n"),
		...(next === -1 ? [] : lines.slice(end)),
	].join("\n");
}

/** The day's review in the growth log's sections; empty sections are left out. */
export function formatReview(review: {
	done: string[];
	learned?: string;
	next?: string;
}): string {
	const sections: [string, (string | undefined)[]][] = [
		["做了什么", review.done],
		["学到了", [review.learned]],
		["下次改进", [review.next]],
	];
	return sections
		.map(([heading, lines]) => {
			const bullets = lines
				.map((line) => line?.trim().replace(/^-\s*/, "") ?? "")
				.filter(Boolean)
				.map((line) => `- ${line}`);
			return bullets.length > 0 ? `**${heading}**\n${bullets.join("\n")}` : "";
		})
		.filter(Boolean)
		.join("\n\n");
}
