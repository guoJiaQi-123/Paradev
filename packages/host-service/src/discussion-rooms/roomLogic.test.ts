import { expect, test } from "bun:test";
import {
	applyStances,
	buildResearchPrompt,
	buildSummaryPrompt,
	buildTurnPrompt,
	checkNickname,
	formatIssues,
	issueStatus,
	needsResearch,
	parseMentions,
	pendingQuestion,
	promptTurn,
	type Room,
	type RoomMember,
	type RoomMessage,
	researchTodo,
	roundConverged,
	shuffleRound,
	splitStances,
	stripSelfPrefix,
	topicTitle,
	unspokenThisRound,
} from "./roomLogic";

const member = (id: string, nickname: string): RoomMember => ({
	id,
	nickname,
	agentId: "a",
	agentLabel: "Claude",
	harness: "claude-acp",
	modelId: null,
	modelLabel: null,
	color: 0,
	sessionId: null,
	seenSeq: 0,
	introDone: false,
	removed: false,
});

const msg = (
	seq: number,
	role: RoomMessage["role"],
	text: string,
	memberId?: string,
	label?: string,
): RoomMessage => ({
	id: `m${seq}`,
	seq,
	role,
	text,
	memberId,
	label,
	status: "done",
	round: 1,
	createdAt: 0,
});

test("nicknames are trimmed, bounded and unique", () => {
	expect(checkNickname(" 老 周 ", [])).toBe("老周");
	expect(() => checkNickname("  ", [])).toThrow("不能为空");
	expect(() => checkNickname("主持人", [])).toThrow("主持人");
	expect(() => checkNickname("a@b", [])).toThrow("@");
	expect(() => checkNickname("老周", ["老周"])).toThrow("已经被占用");
	expect(() => checkNickname("一二三四五六七八九十十一十二", [])).toThrow("12");
});

test("mentions come back in the order they are written", () => {
	const ms = [member("a", "青柠"), member("b", "老周"), member("c", "北辰")];
	expect(parseMentions("@老周 先说，然后 @青柠", ms)).toEqual(["b", "a"]);
	expect(parseMentions("没有点名", ms)).toEqual([]);
});

test("a round never opens with the previous speaker", () => {
	for (let i = 0; i < 50; i++) {
		const order = shuffleRound(["a", "b", "c"], "a");
		expect(order[0]).not.toBe("a");
		expect([...order].sort()).toEqual(["a", "b", "c"]);
	}
	expect(shuffleRound(["a"], "a")).toEqual(["a"]);
});

test("prompts brief newcomers fully and later send only what is new", () => {
	const a = member("a", "青柠");
	const b = member("b", "老周");
	const room = {
		topic: "要不要换 JWT",
		members: [a, b],
		messages: [
			msg(1, "user", "先各自说说", undefined, "主持人"),
			msg(2, "round", "第 1 轮"),
			msg(3, "member", "我赞成", "a", "青柠"),
			msg(4, "member", "我反对", "b", "老周"),
		],
	} as unknown as Room;

	const intro = buildTurnPrompt(room, b);
	expect(intro).toContain("话题：要不要换 JWT");
	expect(intro).toContain("「青柠」、「老周」（你是「老周」）");
	expect(intro).toContain("【主持人】：先各自说说");
	expect(intro).not.toContain("第 1 轮");

	const later = buildTurnPrompt(room, { ...a, introDone: true, seenSeq: 2 });
	expect(later).toContain("【老周】：我反对");
	expect(later).not.toContain("我赞成");
	expect(later).not.toContain("先各自说说");

	const nothingNew = buildTurnPrompt(room, {
		...b,
		introDone: true,
		seenSeq: 4,
	});
	expect(nothingNew).toContain("没有新的发言");
});

test("a model's own name is stripped from the front of its reply", () => {
	expect(stripSelfPrefix("【青柠】：我觉得可以", "青柠")).toBe("我觉得可以");
	expect(stripSelfPrefix("青柠: 我觉得可以", "青柠")).toBe("我觉得可以");
	expect(stripSelfPrefix("我觉得青柠: 可以", "青柠")).toBe("我觉得青柠: 可以");
});

test("a long topic is titled by its first line", () => {
	expect(topicTitle("\n  讨论主题：bad case 的定义\n\n【背景】很长很长")).toBe(
		"bad case 的定义",
	);
	expect(topicTitle("要不要换 JWT？")).toBe("要不要换 JWT？");
	expect(topicTitle("话题：")).toBe("话题：");
	expect(topicTitle("   ")).toBe("");
});

// The event order a real Devbox session produced for a speaker's first turn.
test("a prompt's turn is followed through its placeholder and only ends when it finishes", () => {
	const turnOf = new Map<string, string>();
	const turns = new Map<
		string,
		{ status: "running" | "completed" | "failed" | "interrupted" }
	>();
	let known: string | null = null;
	const step = () => {
		const r = promptTurn("prompt", turnOf, turns, known);
		known = r.turnId;
		return r;
	};

	// Queued while the session starts: filed under a placeholder turn.
	turnOf.set("prompt", "placeholder");
	expect(step()).toEqual({ turnId: "placeholder", finished: null });
	// The real turn starts (its "running" event comes first), then the
	// prompt is re-sent under it.
	turns.set("real", { status: "running" });
	expect(step().finished).toBeNull();
	turnOf.set("prompt", "real");
	expect(step()).toEqual({ turnId: "real", finished: null });
	// Progress events are not an end; completion is.
	turns.set("real", { status: "running" });
	expect(step().finished).toBeNull();
	turns.set("real", { status: "completed" });
	expect(step()).toEqual({ turnId: "real", finished: { status: "completed" } });
	// Before the prompt is acknowledged nothing is known.
	expect(promptTurn(null, turnOf, turns, null)).toEqual({
		turnId: null,
		finished: null,
	});
});

const roomOf = (fields: Partial<Room>): Room =>
	({
		id: "r",
		topic: "要不要换 JWT",
		workspaceId: "w",
		hostId: "h",
		organizationId: "o",
		workspaceLabel: "w",
		mode: "random",
		status: "running",
		pauseReason: null,
		round: 1,
		roundsTarget: 3,
		costUsd: 0,
		members: [],
		messages: [],
		createdAt: 0,
		updatedAt: 0,
		...fields,
	}) as Room;

test("research briefs are written alone, then everyone gets all of them", () => {
	const a = member("a", "青柠");
	const b = member("b", "老周");
	const room0 = roomOf({ researchFirst: true, round: 0, members: [a, b] });
	expect(needsResearch(room0)).toBe(true);
	expect(needsResearch({ ...room0, researchDone: true })).toBe(false);
	expect(needsResearch(roomOf({}))).toBe(false);

	const brief = buildResearchPrompt(room0, b);
	expect(brief).toContain("话题：要不要换 JWT");
	expect(brief).toContain("（你是「老周」）");
	expect(brief).toContain("调研简报");
	expect(brief).toContain("请主持人补充");

	const research = (seq: number, id: string, nick: string, text: string) => ({
		...msg(seq, "member", text, id, nick),
		kind: "research" as const,
		round: 0,
	});
	const messages = [
		{ ...msg(1, "round", "调研阶段"), round: 0 },
		research(2, "a", "青柠", "A 查到的事实"),
		research(3, "b", "老周", "B 查到的事实"),
		msg(4, "user", "补充：用的是 Redis 存 session"),
		msg(5, "round", "第 1 轮"),
		{ ...msg(6, "member", "", "b", "老周"), status: "streaming" as const },
	];
	const after = roomOf({
		researchFirst: true,
		researchDone: true,
		members: [a, b],
		messages,
	});
	const first = buildTurnPrompt(after, { ...b, introDone: true, seenSeq: 1 });
	expect(first).toContain("调研结束");
	expect(first).toContain("【青柠 · 调研简报】：A 查到的事实");
	expect(first).toContain("用的是 Redis");
	expect(first).not.toContain("B 查到的事实");
	expect(first).toContain("发言要求");

	// A failed brief is still owed; a finished one isn't.
	const failed = { ...research(3, "b", "老周", ""), status: "error" as const };
	expect(
		researchTodo(
			roomOf({
				members: [a, b],
				messages: [messages[1], failed] as RoomMessage[],
			}),
		),
	).toEqual(["b"]);
});

test("the rest of a round is rebuilt from the record; failures don't count", () => {
	const members = [
		member("a", "青柠"),
		member("b", "老周"),
		member("c", "北辰"),
	];
	const failed = {
		...msg(2, "member", "", "b", "老周"),
		status: "error" as const,
	};
	const room = roomOf({
		members,
		messages: [
			msg(1, "round", "第 1 轮"),
			failed,
			msg(3, "member", "好", "c", "北辰"),
		],
	});
	expect(unspokenThisRound(room)).toEqual(["a", "b"]);
	expect(unspokenThisRound({ ...room, round: 2 })).toEqual(["a", "b", "c"]);
});

test("a question to the moderator is flagged until the moderator speaks", () => {
	const asks = msg(
		2,
		"member",
		"我同意分阶段。工作目录里没找到 schema 文件，请主持人给路径。其余没意见",
		"a",
		"青柠",
	);
	const room = roomOf({ messages: [msg(1, "round", "第 1 轮"), asks] });
	expect(pendingQuestion(room)?.excerpt).toBe(
		"工作目录里没找到 schema 文件，请主持人给路径。",
	);
	expect(
		pendingQuestion({
			...room,
			messages: [...room.messages, msg(3, "user", "路径是 x")],
		}),
	).toBeNull();
	expect(
		pendingQuestion(roomOf({ messages: [msg(1, "member", "没问题", "a")] })),
	).toBeNull();
});

test("participants are told they have full access and to look data up themselves", () => {
	const pi = { ...member("p", "阿岚"), harness: "pi-acp" };
	const claude = member("c", "青柠");
	const room = roomOf({ round: 0, members: [pi, claude] });
	for (const m of [pi, claude]) {
		expect(buildResearchPrompt(room, m)).toContain("你有完整权限");
		expect(buildTurnPrompt(room, m)).toContain("你有完整权限");
	}
	expect(buildSummaryPrompt(room)).toContain("不要写到文件里");
});

test("a speech's 表态 block is split off and read leniently", () => {
	const { body, lines } = splitStances(
		[
			"我同意按故障步去重。",
			"",
			"**表态：**",
			"- #1 支持：一次补丁只算一个故障（证据：reports/audit_76.json）",
			"- #2 反对：样本太少（推断）",
			"- #3 修正",
			"- 乱写的一行",
			"- 新议题：零验证要先看有没有校验命令",
		].join("\n"),
	);
	expect(body).toBe("我同意按故障步去重。");
	expect(lines).toEqual([
		{
			issue: 1,
			stance: "支持",
			reason: "一次补丁只算一个故障",
			basis: "证据：reports/audit_76.json",
		},
		{ issue: 2, stance: "反对", reason: "样本太少", basis: "推断" },
		{ issue: 3, stance: "修正", reason: "" },
		{ issue: null, text: "零验证要先看有没有校验命令" },
	]);
	expect(splitStances("没有表态的发言").lines).toEqual([]);
});

test("the issue list tracks sides, flips and when everyone agrees", () => {
	const a = member("a", "青柠");
	const b = member("b", "老周");
	let issues = applyStances(
		[],
		"a",
		[{ issue: null, text: "按故障步去重" }],
		5,
	);
	expect(issues).toHaveLength(1);
	expect(issueStatus(issues[0] as never, ["a", "b"])).toBe("open");
	issues = applyStances(
		issues,
		"b",
		[{ issue: 1, stance: "反对", reason: "太粗" }],
		6,
	);
	issues = applyStances(
		issues,
		"b",
		[{ issue: 1, stance: "支持", reason: "看了数据", basis: "证据：x.json" }],
		9,
	);
	const issue = issues[0];
	expect(issue?.stances.b?.was).toBe("反对");
	expect(issueStatus(issue as never, ["a", "b"])).toBe("agreed");
	// Unknown issue numbers and repeated issues are ignored.
	expect(
		applyStances(issues, "a", [{ issue: 7, stance: "反对", reason: "" }], 10),
	).toEqual(issues);
	expect(
		applyStances(issues, "b", [{ issue: null, text: "按故障步去重" }], 10),
	).toHaveLength(1);
	const room = roomOf({ members: [a, b], issues, round: 2 });
	expect(formatIssues(room)).toContain("#1 按故障步去重 —— 已一致");
	expect(formatIssues(room, true)).toContain("由反对改为支持");
	expect(roundConverged(room, 2)).toBe(true);
	expect(buildTurnPrompt({ ...room, members: [a, b] }, a)).toContain(
		"分歧清单",
	);
});

test("a round converges when nobody has anything new", () => {
	const a = member("a", "青柠");
	const b = member("b", "老周");
	const said = (seq: number, who: string, text: string): RoomMessage => ({
		...msg(seq, "member", text, who, who),
		round: 2,
	});
	const quiet = roomOf({
		members: [a, b],
		round: 2,
		messages: [said(1, "a", "同意，无补充"), said(2, "b", "同意，无补充。")],
	});
	expect(roundConverged(quiet, 2)).toBe(true);
	const busy = roomOf({
		...quiet,
		messages: [said(1, "a", "同意，无补充"), said(2, "b", "我反对")],
	});
	expect(roundConverged(busy, 2)).toBe(false);
});

test("in a parallel round a participant sees the record as the round began", () => {
	const a = { ...member("a", "青柠"), introDone: true, seenSeq: 1 };
	const b = member("b", "老周");
	const room = roomOf({
		members: [a, b],
		round: 2,
		messages: [
			msg(2, "member", "上一轮老周的话", "b", "老周"),
			msg(3, "round", "第 2 轮"),
			msg(4, "member", "这一轮老周抢先说的话", "b", "老周"),
		],
	});
	const prompt = buildTurnPrompt(room, a, 3);
	expect(prompt).toContain("上一轮老周的话");
	expect(prompt).not.toContain("这一轮老周抢先说的话");
	expect(buildTurnPrompt(room, a)).toContain("这一轮老周抢先说的话");
});

test("a cut-off speech doesn't count as having spoken this round", () => {
	const a = member("a", "青柠");
	const b = member("b", "老周");
	const room = roomOf({
		members: [a, b],
		round: 1,
		messages: [
			msg(1, "member", "说完了", "a", "青柠"),
			{ ...msg(2, "member", "说到一半", "b", "老周"), status: "interrupted" },
		],
	});
	expect(unspokenThisRound(room)).toEqual(["b"]);
});
