/**
 * Discussion rooms: a few agents discuss one topic, the user moderates.
 *
 * Each participant is a hidden chat session with full access on the
 * workspace's host, so it can look into what it talks about. The room keeps
 * its own transcript; when a participant's turn comes it is sent everything
 * said since it last spoke. Participants only ever see nicknames, and
 * everything relayed to them is phrased as the moderator quoting the meeting,
 * which keeps gateways from treating the quotes as injected instructions.
 *
 * Every speech ends with a 表态 block: a stance on each open issue, and any
 * new issue. The room keeps those as an issue list, which tells when the
 * discussion has converged and gives the summary its skeleton.
 *
 * This file is the pure part (rules and prompts); roomEngine.ts runs it. The
 * desktop imports it too, for the types and display helpers.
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
/** Parallel: everyone in a round answers the same record at once. */
export type TurnOrder = "parallel" | "sequential";
export type RoomStatus = "idle" | "running" | "paused" | "summarizing";
export type PauseReason =
	| "rounds"
	| "stopped"
	| "waiting"
	| "error"
	| "restart"
	| "summary"
	| "research"
	| "converged";

/**
 * Harnesses that can sit in a room, with the mode that lets them run anything
 * without asking. Null: the harness never asks anyway.
 */
export const FULL_ACCESS_MODE: Record<string, string | null> = {
	"claude-acp": "bypassPermissions",
	"codex-acp": "agent-full-access",
	"pdev-acp": "bypassPermissions",
	"pi-acp": null,
	// No bypass mode; auto still asks before irreversible actions.
	"agy-acp": "auto",
};

export type Stance = "支持" | "反对" | "修正";

/** One line of a speech's 表态 block: a stance on an issue, or a new issue. */
export type StanceLine =
	| { issue: number; stance: Stance; reason: string; basis?: string }
	| { issue: null; text: string };

export interface IssueStance {
	stance: Stance;
	reason: string;
	/** "证据：…", "推断" or "假设", as the speaker tagged it. */
	basis?: string;
	seq: number;
	/** The stance before this one, when it changed. */
	was?: Stance;
}

/** A claim the participants take sides on; raised in some speech's 表态. */
export interface Issue {
	id: number;
	text: string;
	by: string;
	seq: number;
	/** Member id -> latest stance. */
	stances: Record<string, IssueStance>;
}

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
	/** A brief written in the research phase, before the discussion. */
	kind?: "research";
	/** The speech's 表态 block, split off its text. */
	stances?: StanceLine[];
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
	/** Unset on rooms from before parallel rounds: sequential. */
	turnOrder?: TurnOrder;
	status: RoomStatus;
	pauseReason: PauseReason | null;
	round: number;
	roundsTarget: number;
	costUsd: number;
	/** Everyone researches on their own and writes a brief before round 1. */
	researchFirst?: boolean;
	researchDone?: boolean;
	members: RoomMember[];
	messages: RoomMessage[];
	issues?: Issue[];
	createdAt: number;
	updatedAt: number;
};

export const activeMembers = (room: Room) =>
	room.members.filter((m) => !m.removed);

export const isParallel = (room: Room) => room.turnOrder === "parallel";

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
		const who = m.label ?? MODERATOR;
		const tag = m.kind === "research" ? `${who} · 调研简报` : who;
		parts.push(`【${tag}】：${text}${cut}`);
	}
	return parts.join("\n\n");
}

const ACCESS =
	"讨论涉及的代码就在当前工作目录里。你有完整权限，可以读文件、运行命令和脚本、查数据来调研，不需要请示。缺什么数据就自己去查，查不到再请主持人补充。调研用的临时脚本和文件放到 /tmp 下。";

const STANCE_RULE = `- 发言最后另起一行写「表态：」，下面每行一条：
  - 对分歧清单里每个议题：「#编号 支持/反对/修正：一句话理由（证据：出处 / 推断 / 假设）」；
  - 有新的争议点：「新议题：一句可以支持或反对的主张」。
  改变之前的立场必须给出新证据。表态不计入字数。`;

const RULES = `发言要求：
- 先判断你是否真的同意前面的观点：不同意就直接反驳并给出理由；同意就不要复述，一句话表态后只补充新的东西。
- 回应某人时点名，并用一句话指明你回应的是 Ta 的哪个主张。
- 每次发言都要推进讨论：给出具体方案、判断标准、反例或可验证的做法，不要泛泛评价。
- 区分依据和推测：引用代码或背景材料时说明出处；没有依据的数字和判断，标明是建议或推测。
- 300 字以内，可以用简短列表，不要用标题；只写你自己的发言，不要替别人发言，不要在开头写自己的名字。
- 没有新观点时只回复「同意，无补充」；认为可以收敛时，直接给出你心目中的结论草案。
- 缺少的数据先自己去查；确实查不到的，说明缺什么，请主持人补充。
${STANCE_RULE}`;

const REMINDER =
	"（300 字以内，不含表态；先回应你不同意的地方，再补充新的；没有新观点就只回复「同意，无补充」；最后写表态；你有完整权限，缺数据就自己运行命令去查）";

function framing(room: Room, member: RoomMember): string[] {
	const me = member.nickname;
	const names = activeMembers(room)
		.map((m) => `「${m.nickname}」`)
		.join("、");
	return [
		"我在组织一场多人讨论，由我主持，你是参与者之一。",
		`话题：${room.topic}`,
		`参与者：${names}（你是「${me}」）。我（主持人）也会随时插话。`,
		ACCESS,
	];
}

/**
 * Before the discussion: every participant looks into the topic on its own
 * and writes a brief. They run at the same time and don't see each other's
 * briefs until the discussion starts.
 */
export function buildResearchPrompt(room: Room, member: RoomMember): string {
	const me = member.nickname;
	return [
		...framing(room, member),
		"",
		"正式讨论之前，请你先独立调研，写一份调研简报。其他人也在同时调研，你们看不到彼此的简报；讨论开始时，所有人的简报都会发给大家。",
		"调研要求：",
		"- 先想清楚这个话题需要哪些信息，再去工作目录里查相关的代码、文档和数据，需要统计就自己写脚本跑，尽量用一手材料；",
		"- 简报包含四部分：",
		"  1. 关键事实：每条注明出处（文件路径，或话题原文）；",
		"  2. 和话题相关、别人可能不知道的背景；",
		"  3. 还缺什么信息：查不到或需要确认的，直接列出来，请主持人补充；",
		"  4. 你的初步判断：观点和理由，推测要标明是推测。",
		"- 800 字以内，用列表，不写空话；只写你自己的简报，不要在开头写自己的名字。",
		"- 简报最后另起一行写「表态：」，下面每行一条你认为讨论中必须定下来的议题，写成「新议题：一句可以支持或反对的主张」，最多 3 条。",
		"",
		`现在请「${me}」开始调研。`,
	].join("\n");
}

/**
 * What a participant is sent when its turn comes. `cutoff`: in a parallel
 * round, the record as it stood when the round began; the others' answers in
 * the same round come next time.
 */
export function buildTurnPrompt(
	room: Room,
	member: RoomMember,
	cutoff?: number,
): string {
	const me = member.nickname;
	// Its own words are left out (its session remembers them), except when it
	// starts over in a new session and needs the whole record again.
	const history = formatTranscript(
		room.messages.filter(
			(m) =>
				m.seq > member.seenSeq &&
				(cutoff === undefined || m.seq <= cutoff) &&
				m.role !== "summary" &&
				(m.memberId !== member.id || !member.introDone),
		),
	);
	const issues = formatIssues(room);
	const ask = `${issues ? `\n${issues}\n\n` : ""}现在请「${me}」发言${REMINDER}。`;
	if (!member.introDone) {
		return [
			...framing(room, member),
			"",
			RULES,
			"",
			history ? `目前的讨论记录：\n\n${history}\n` : "讨论刚开始。\n",
			ask,
		].join("\n");
	}
	// Right after the research phase: everyone's briefs, then the rules.
	if (lastOwnKind(room, member) === "research")
		return [
			"调研结束，下面是所有人的调研简报（以及期间主持人的补充）：",
			"",
			history || "（其他人没有交简报。）",
			"",
			"现在开始正式讨论。",
			RULES,
			"",
			ask,
		].join("\n");
	if (history) return `上次你发言之后的讨论：\n\n${history}\n\n${ask}`;
	return `（你上次发言之后没有新的发言。）${ask}`;
}

function lastOwnKind(
	room: Room,
	member: RoomMember,
): RoomMessage["kind"] | "speech" | null {
	for (let i = room.messages.length - 1; i >= 0; i--) {
		const m = room.messages[i];
		if (
			m?.role === "member" &&
			m.memberId === member.id &&
			m.status !== "streaming"
		)
			return m.kind ?? "speech";
	}
	return null;
}

/** Research is on and not finished yet. */
export function needsResearch(room: Room): boolean {
	return room.researchFirst === true && room.researchDone !== true;
}

/** Who still owes a brief: no finished one on record yet. */
export function researchTodo(room: Room): string[] {
	const done = new Set(
		room.messages
			.filter(
				(m) =>
					m.role === "member" && m.kind === "research" && m.status === "done",
			)
			.map((m) => m.memberId),
	);
	return activeMembers(room)
		.map((m) => m.id)
		.filter((id) => !done.has(id));
}
/**
 * Who still has to speak this round, from the record (the in-memory round
 * plan is gone after a restart). A failed or cut-off speech doesn't count.
 */
export function unspokenThisRound(room: Room): string[] {
	const spoke = new Set(
		room.messages
			.filter(
				(m) =>
					m.role === "member" &&
					m.round === room.round &&
					m.kind !== "research" &&
					m.status === "done",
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
	const issues = formatIssues(room, true);
	const speeches = formatTranscript(
		room.messages.filter((m) => m.role !== "summary" && m.kind !== "research"),
	);
	return `下面是一场讨论的记录，话题是：${room.topic}
发言者用昵称表示，「${MODERATOR}」是我。${issues ? "大家对每个议题的表态汇总成了下面的分歧清单。" : ""}

${issues ? `${issues}\n\n` : ""}讨论记录（不含各自的调研简报）：

${speeches}

请你作为记录员写一份讨论总结，用 Markdown：
- 如果话题里写明了期望产出（比如「期望结论」），先按那个结构逐项给出；
- 然后附上：
  1. **共识**：大家都同意的观点${issues ? "（分歧清单里已一致的议题）" : ""}；
  2. **多数意见与少数意见**：还没一致的议题，谁主张、谁反对、各自的理由（用昵称指代）；
  3. **立场变化**：谁在什么议题上改了立场、凭什么；
  4. **需要数据或实验验证的假设**；
  5. **建议的下一步**：具体、可执行的行动项。
只依据这些记录写，不要加入讨论里没有出现过的结论，也不需要再去查资料。把总结全文直接写在回复里，不要写到文件里；只输出总结本身。`;
}

// ------------------------------------------------------------------ issues

const STANCES: readonly Stance[] = ["支持", "反对", "修正"];
const STANCE_HEAD = /^[\s>*_-]*表态[*_\s]*[:：]/;

/**
 * Splits the closing 表态 block off a speech. Lenient: list markers, bold and
 * full- or half-width colons are all fine; lines it can't read are dropped.
 */
export function splitStances(text: string): {
	body: string;
	lines: StanceLine[];
} {
	const rows = text.split("\n");
	let at = -1;
	for (let i = rows.length - 1; i >= 0; i--) {
		if (STANCE_HEAD.test(rows[i] ?? "")) {
			at = i;
			break;
		}
	}
	if (at < 0) return { body: text.trim(), lines: [] };
	const lines: StanceLine[] = [];
	const head = (rows[at] ?? "").replace(STANCE_HEAD, "");
	for (const raw of [head, ...rows.slice(at + 1)]) {
		const line = raw
			.replace(/^[\s>*_\-•·]*(\d+[.、)）]\s*)?/, "")
			.replace(/\*\*/g, "")
			.trim();
		if (!line) continue;
		const fresh = /^新议题\s*[:：]\s*(.+)$/.exec(line);
		if (fresh?.[1]) {
			lines.push({ issue: null, text: fresh[1].trim() });
			continue;
		}
		const said = /^#\s*(\d+)\s*(支持|反对|修正)\s*[:：]?\s*(.*)$/.exec(line);
		if (!said?.[1] || !said[2]) continue;
		let reason = (said[3] ?? "").trim();
		const tag =
			/[（(]\s*(证据\s*[:：][^）)]*|推断|假设)\s*[）)]\s*[。.]?$/.exec(reason);
		if (tag?.[1]) reason = reason.slice(0, tag.index).trim();
		lines.push({
			issue: Number(said[1]),
			stance: said[2] as Stance,
			reason,
			...(tag?.[1] ? { basis: tag[1].replace(/\s+/g, "") } : {}),
		});
	}
	return { body: rows.slice(0, at).join("\n").trim(), lines };
}

/** The issue list after one speaker's 表态; a new issue starts with its author for it. */
export function applyStances(
	issues: readonly Issue[],
	memberId: string,
	lines: readonly StanceLine[],
	seq: number,
): Issue[] {
	const next = issues.map((i) => ({ ...i, stances: { ...i.stances } }));
	for (const line of lines) {
		if (line.issue === null) {
			const text = line.text.slice(0, 200);
			if (next.some((i) => i.text === text)) continue;
			next.push({
				id: (next.at(-1)?.id ?? 0) + 1,
				text,
				by: memberId,
				seq,
				stances: { [memberId]: { stance: "支持", reason: "提出者", seq } },
			});
			continue;
		}
		const issue = next.find((i) => i.id === line.issue);
		if (!issue) continue;
		const before = issue.stances[memberId];
		const was =
			before && before.stance !== line.stance ? before.stance : undefined;
		issue.stances[memberId] = {
			stance: line.stance,
			reason: line.reason.slice(0, 200),
			...(line.basis ? { basis: line.basis } : {}),
			seq,
			...(was ? { was } : {}),
		};
	}
	return next;
}

/** Agreed: every participant supports it; rejected: every one opposes it. */
export function issueStatus(
	issue: Issue,
	memberIds: readonly string[],
): "agreed" | "rejected" | "open" {
	const stances = memberIds.map((id) => issue.stances[id]?.stance);
	if (stances.length > 0 && stances.every((s) => s === "支持")) return "agreed";
	if (stances.length > 0 && stances.every((s) => s === "反对"))
		return "rejected";
	return "open";
}

/** A stance changed without evidence behind it: worth a second look. */
export const unbackedFlip = (s: IssueStance) =>
	s.was !== undefined && !s.basis?.startsWith("证据");

/** The issue list as participants read it; `withReasons` adds who said what, for the summary. */
export function formatIssues(room: Room, withReasons = false): string {
	const issues = room.issues ?? [];
	if (issues.length === 0) return "";
	const ids = activeMembers(room).map((m) => m.id);
	const name = (id: string) =>
		room.members.find((m) => m.id === id)?.nickname ?? "已离开的参与者";
	const lines = issues.map((issue) => {
		const status = issueStatus(issue, ids);
		const sides = STANCES.flatMap((stance) => {
			const who = ids.filter((id) => issue.stances[id]?.stance === stance);
			return who.length ? [`${stance}：${who.map(name).join("、")}`] : [];
		});
		const silent = ids.filter((id) => !issue.stances[id]);
		if (silent.length) sides.push(`未表态：${silent.map(name).join("、")}`);
		const tag =
			status === "agreed"
				? "已一致"
				: status === "rejected"
					? "已否决"
					: "未一致";
		const head = `#${issue.id} ${issue.text} —— ${tag}（${sides.join("；")}）`;
		if (!withReasons) return head;
		const notes = ids.flatMap((id) => {
			const s = issue.stances[id];
			if (!s || s.reason === "提出者") return [];
			const turned = s.was ? `（由${s.was}改为${s.stance}）` : "";
			const basis = s.basis ? `（${s.basis}）` : "";
			return [`  - ${name(id)} ${s.stance}${turned}：${s.reason}${basis}`];
		});
		return [head, ...notes].join("\n");
	});
	return `分歧清单：\n${lines.join("\n")}`;
}

/**
 * A round needs no more after it: every issue is settled, or nobody had
 * anything new (each said 同意，无补充 and raised no issue).
 */
export function roundConverged(room: Room, round: number): boolean {
	const ids = activeMembers(room).map((m) => m.id);
	const issues = room.issues ?? [];
	if (issues.length > 0 && issues.every((i) => issueStatus(i, ids) !== "open"))
		return true;
	const speeches = room.messages.filter(
		(m) =>
			m.role === "member" &&
			m.round === round &&
			m.kind !== "research" &&
			m.status === "done",
	);
	return (
		speeches.length >= ids.length &&
		speeches.every(
			(m) =>
				/^同意[，,]?\s*无补充[。.]?$/.test(m.text.trim()) &&
				!(m.stances ?? []).some((l) => l.issue === null),
		)
	);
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
