/**
 * Discussion rooms: a few agents discuss one topic, the user moderates.
 *
 * Each participant is a hidden, read-only chat session on the workspace's
 * host, so it may read the code it talks about. The room keeps its own
 * transcript; when a participant's turn comes it is sent everything said
 * since it last spoke. Participants only ever see nicknames, and everything
 * relayed to them is phrased as the moderator quoting the meeting, which keeps
 * gateways from treating the quotes as injected instructions.
 *
 * This file is the pure part (rules and prompts); roomEngine.ts runs it.
 */

export const MODERATOR = "主持人";
export const MIN_MEMBERS = 2;
export const MAX_MEMBERS = 6;
export const NICKNAMES = [
	"青柠",
	"老周",
	"北辰",
	"小鹿",
	"墨白",
	"阿岚",
	"橘子",
	"南风",
	"木木",
	"星河",
	"阿哲",
	"松果",
	"半夏",
	"一一",
];

export type RoomMode = "random" | "manual";
export type RoomStatus = "idle" | "running" | "paused" | "summarizing";
export type PauseReason =
	| "rounds"
	| "stopped"
	| "waiting"
	| "error"
	| "restart"
	| "summary";

export interface RoomMember {
	id: string;
	nickname: string;
	/** The host agent config the participant runs as. */
	agentId: string;
	agentLabel: string;
	harness: string;
	modelId: string | null;
	modelLabel: string | null;
	color: number;
	sessionId: string | null;
	/** Last message seq it has been sent; it is sent what came after. */
	seenSeq: number;
	/** The session's cumulative cost the last time it reported one. */
	sessionCostUsd?: number;
	/** False until its session has been given the opening brief. */
	introDone: boolean;
	removed: boolean;
}

export interface RoomMessage {
	id: string;
	seq: number;
	/** "round" marks the start of a round in random mode. */
	role: "member" | "user" | "system" | "summary" | "round";
	memberId?: string;
	label?: string;
	text: string;
	status: "done" | "streaming" | "interrupted" | "error";
	round: number;
	activity?: string;
	error?: string;
	costUsd?: number;
	createdAt: number;
}

// A type, not an interface, so it passes as plain JSON to the store.
export type Room = {
	id: string;
	topic: string;
	workspaceId: string;
	hostId: string;
	organizationId: string;
	/** "project / workspace", kept for when the workspace is gone. */
	workspaceLabel: string;
	mode: RoomMode;
	status: RoomStatus;
	pauseReason: PauseReason | null;
	round: number;
	roundsTarget: number;
	costUsd: number;
	/** Round 1 is blind: nobody sees the others' first answers. */
	blindFirstRound?: boolean;
	members: RoomMember[];
	messages: RoomMessage[];
	createdAt: number;
	updatedAt: number;
};

export const activeMembers = (room: Room) =>
	room.members.filter((m) => !m.removed);

/** Spaces dropped; throws a message fit for a toast when it is unusable. */
export function checkNickname(raw: string, taken: readonly string[]): string {
	const name = raw.replace(/\s+/g, "");
	if (!name) throw new Error("昵称不能为空");
	if ([...name].length > 12) throw new Error("昵称最多 12 个字");
	if (name === MODERATOR || /[【】@]/.test(name))
		throw new Error(`昵称不能是「${MODERATOR}」，也不能包含 【】 或 @`);
	if (taken.includes(name)) throw new Error(`昵称「${name}」已经被占用`);
	return name;
}

export function pickNickname(taken: readonly string[]): string {
	const free = NICKNAMES.filter((n) => !taken.includes(n));
	return (
		free[Math.floor(Math.random() * free.length)] ?? `成员${taken.length + 1}`
	);
}

/** Members named as "@nickname", in the order they first appear. */
export function parseMentions(
	text: string,
	members: readonly Pick<RoomMember, "id" | "nickname">[],
): string[] {
	return members
		.map((m) => ({ id: m.id, at: text.indexOf(`@${m.nickname}`) }))
		.filter((x) => x.at >= 0)
		.sort((a, b) => a.at - b.at)
		.map((x) => x.id);
}

/** A random order for one round; the last speaker never goes first again. */
export function shuffleRound(
	ids: readonly string[],
	lastSpeaker: string | null,
	random: () => number = Math.random,
): string[] {
	const order = [...ids];
	for (let i = order.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[order[i], order[j]] = [order[j] as string, order[i] as string];
	}
	if (order.length > 1 && order[0] === lastSpeaker)
		order.push(order.shift() as string);
	return order;
}

export function formatTranscript(messages: readonly RoomMessage[]): string {
	const parts: string[] = [];
	for (const m of messages) {
		if (m.role === "round" || m.status === "streaming") continue;
		if (m.role === "system") {
			parts.push(`（${m.text}）`);
			continue;
		}
		const text = m.text.trim();
		if (!text) continue;
		const cut = m.status === "interrupted" ? "（发言被打断）" : "";
		parts.push(`【${m.label ?? MODERATOR}】：${text}${cut}`);
	}
	return parts.join("\n\n");
}

const RULES = `发言要求：
- 直接给出你的观点和理由，可以赞同、补充或反驳其他人；回应某人时用昵称称呼对方；
- 每次发言控制在 300 字以内，不要复述别人已经说过的内容；
- 没有新的观点时，只回复「同意，无补充」；
- 只写你自己的发言，不要替别人发言，也不要在开头写自己的名字；
- 讨论里大家只用昵称，不需要介绍自己的身份。`;

/** What a participant is sent when its turn comes. */
export function buildTurnPrompt(room: Room, member: RoomMember): string {
	const me = member.nickname;
	// Its own words are left out (its session remembers them), except when it
	// starts over in a new session and needs the whole record again.
	const blind = isBlindTurn(room);
	const history = formatTranscript(
		room.messages.filter(
			(m) =>
				m.seq > member.seenSeq &&
				m.role !== "summary" &&
				(m.memberId !== member.id || !member.introDone) &&
				!(blind && hiddenInBlindRound(m, member)),
		),
	);
	const blindNote =
		"这一轮是独立发言：你看不到其他人这一轮的观点，请直接给出你自己的完整判断；下一轮起会看到大家的发言，再互相回应。";
	if (!member.introDone) {
		const names = activeMembers(room)
			.map((m) => `「${m.nickname}」`)
			.join("、");
		return [
			"我在组织一场多人讨论，由我主持，你是参与者之一。",
			`话题：${room.topic}`,
			`参与者：${names}（你是「${me}」）。我（主持人）也会随时插话。`,
			"讨论涉及的代码就在当前工作目录里，需要时可以打开文件查看来支撑你的观点。注意：这里只能读文件，不能运行任何命令或脚本（会被直接拒绝，你的发言也会因此中断），也不能修改文件；拿不到的信息就直接说明，请主持人补充。",
			"",
			RULES,
			...(blind ? ["", blindNote] : []),
			"",
			history ? `目前的讨论记录：\n\n${history}\n` : "讨论刚开始。\n",
			`现在请「${me}」发言。`,
		].join("\n");
	}
	if (blind)
		return `${blindNote}${history ? `\n\n上次你发言之后的讨论：\n\n${history}` : ""}\n\n请「${me}」发言。`;
	if (history)
		return `上次你发言之后的讨论：\n\n${history}\n\n现在请「${me}」继续发言。`;
	return `（你上次发言之后没有新的发言。）请「${me}」继续发言或补充。`;
}

/** Round 1 of a blind room: speakers answer without seeing each other. */
export function isBlindTurn(room: Room): boolean {
	return (
		room.blindFirstRound === true && room.mode === "random" && room.round === 1
	);
}

function hiddenInBlindRound(m: RoomMessage, member: RoomMember): boolean {
	return m.role === "member" && m.round === 1 && m.memberId !== member.id;
}

/**
 * What a speaker has seen once its turn's prompt is out. Normally everything
 * before its message; in a blind round, only up to the first answer it was
 * not shown, so the next round's prompt carries the answers it missed.
 */
export function seenAfterTurn(
	room: Room,
	member: RoomMember,
	messageSeq: number,
): number {
	if (!isBlindTurn(room)) return messageSeq - 1;
	const hidden = room.messages.find(
		(m) => m.seq < messageSeq && hiddenInBlindRound(m, member),
	);
	return hidden ? hidden.seq - 1 : messageSeq - 1;
}

/**
 * Who still has to speak this round, from the record (the in-memory round
 * plan is gone after a restart). A failed speech doesn't count as a turn.
 */
export function unspokenThisRound(room: Room): string[] {
	const spoke = new Set(
		room.messages
			.filter(
				(m) =>
					m.role === "member" && m.round === room.round && m.status !== "error",
			)
			.map((m) => m.memberId),
	);
	return activeMembers(room)
		.map((m) => m.id)
		.filter((id) => !spoke.has(id));
}

/**
 * The latest speech asking the moderator for something, if the moderator
 * hasn't said anything since. Participants are told to ask the moderator
 * for what they can't read.
 */
export function pendingQuestion(
	room: Room,
): { message: RoomMessage; excerpt: string } | null {
	for (let i = room.messages.length - 1; i >= 0; i--) {
		const m = room.messages[i];
		if (!m || m.role === "user") return null;
		if (m.role !== "member" || m.status !== "done") continue;
		const excerpt = moderatorExcerpt(m.text);
		if (excerpt) return { message: m, excerpt };
	}
	return null;
}

/** The sentence of a speech that addresses the moderator, or null. */
export function moderatorExcerpt(text: string): string | null {
	const sentence = text
		.split(/(?<=[。！？?!；;\n])/)
		.map((part) => part.trim())
		.find((part) => part.includes(MODERATOR));
	if (!sentence) return null;
	return sentence.length > 80 ? `${sentence.slice(0, 80)}…` : sentence;
}

export function buildSummaryPrompt(room: Room): string {
	return `下面是一场讨论的完整记录，话题是：${room.topic}
发言者用昵称表示，「${MODERATOR}」是我。

${formatTranscript(room.messages.filter((m) => m.role !== "summary"))}

请你作为记录员写一份讨论总结，用 Markdown，包含：
1. **结论与共识**：大家基本同意的观点；
2. **分歧**：仍有争议的地方，各方的主要理由（用昵称指代）；
3. **待定问题**：还需要确认或调研的事；
4. **建议的下一步**：具体、可执行的行动项。
只输出总结本身。`;
}

/** Models sometimes still open with their own name. */
export function stripSelfPrefix(text: string, nickname: string): string {
	const name = nickname.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return text
		.replace(new RegExp(`^\\s*(【${name}】|${name})\\s*[：:]\\s*`), "")
		.trim();
}

/** The whole discussion as Markdown, for copying out. */
export function transcriptMarkdown(room: Room): string {
	const lines = [`# ${room.topic}`, ""];
	for (const m of room.messages) {
		if (m.role === "round") lines.push(`## ${m.text}`, "");
		else if (m.role === "system") lines.push(`> ${m.text}`, "");
		else if (m.text.trim()) {
			const who = m.role === "summary" ? `总结（${m.label}）` : m.label;
			lines.push(`**${who ?? MODERATOR}**：`, "", m.text.trim(), "");
		}
	}
	return lines.join("\n");
}

/**
 * What a room is called in lists and headers: the topic's first line, minus
 * a leading "话题：" style label. Long topics are full prompts; their first
 * line is the title.
 */
export function topicTitle(topic: string): string {
	const first =
		topic
			.split("\n")
			.map((line) => line.trim())
			.find(Boolean) ?? "";
	return (
		first.replace(/^(讨论主题|讨论话题|话题|主题)\s*[:：]\s*/, "") || first
	);
}

interface TurnLike {
	status: "running" | "completed" | "failed" | "interrupted";
}

/**
 * The turn a sent prompt runs in, and that turn once it has finished.
 * Re-read on every event: a prompt queued while the session starts is filed
 * under a placeholder turn first, then re-sent under the real one. A turn
 * event saying "running" is progress, not an end.
 */
export function promptTurn<T extends TurnLike>(
	promptItemId: string | null,
	turnOf: ReadonlyMap<string, string>,
	turns: ReadonlyMap<string, T>,
	known: string | null,
): { turnId: string | null; finished: T | null } {
	const turnId = (promptItemId && turnOf.get(promptItemId)) || known;
	const turn = turnId ? turns.get(turnId) : undefined;
	return { turnId, finished: turn && turn.status !== "running" ? turn : null };
}
