import { expect, test } from "bun:test";
import {
	buildResearchPrompt,
	buildTurnPrompt,
	checkNickname,
	needsResearch,
	parseMentions,
	pendingQuestion,
	promptTurn,
	type Room,
	type RoomMember,
	type RoomMessage,
	researchTodo,
	shuffleRound,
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

test("a participant the room can't hold to read-only gets the rule in words", () => {
	const pi = { ...member("p", "阿岚"), harness: "pi-acp" };
	const claude = member("c", "青柠");
	const room = roomOf({ round: 0, members: [pi, claude] });
	const piBrief = buildResearchPrompt(room, pi);
	expect(piBrief).toContain("只能运行只读的命令");
	expect(piBrief).not.toContain("不能运行任何命令");
	const claudeBrief = buildResearchPrompt(room, claude);
	expect(claudeBrief).toContain("不能运行任何命令");
	expect(buildTurnPrompt(room, pi)).toContain("绝对不要修改");
});
