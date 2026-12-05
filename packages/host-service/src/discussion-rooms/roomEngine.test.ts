import { expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatRuntime } from "@superset/chat-runtime";
import { createRoomEngine, type WatchResult } from "./roomEngine";
import type { Room, RoomMember } from "./roomLogic";

type Reply = { text: string; fail?: boolean; delayMs?: number };

/** Just enough of ChatRuntime: each prompt answers with `reply(nickname, prompt)`. */
function fakeChat(reply: (who: string, prompt: string) => Reply) {
	const sessions = new Map<string, { live: boolean }>();
	const sinks = new Map<string, (envelope: unknown) => void>();
	const prompts: { sessionId: string; who: string; text: string }[] = [];
	const continued: string[] = [];
	let n = 0;
	const chat = {
		subscribe(
			sessionId: string,
			_o: unknown,
			sink: { send(e: unknown): void },
		) {
			sinks.set(sessionId, sink.send);
			return { unsubscribe: () => sinks.delete(sessionId) };
		},
		commands: {
			createSession() {
				const sessionId = `s${++n}`;
				sessions.set(sessionId, { live: true });
				return { sessionId, epoch: "e" };
			},
			getSession({ sessionId }: { sessionId: string }) {
				const s = sessions.get(sessionId);
				return {
					session: s ? { harnessSessionId: `h-${sessionId}` } : null,
					live: s?.live ?? false,
				};
			},
			continueSession({ sessionId }: { sessionId: string }) {
				continued.push(sessionId);
				sessions.set(sessionId, { live: true });
				return { sessionId, epoch: "e" };
			},
			setMode() {},
			cancelTurn() {},
			respondToApproval() {},
			closeSession: async () => {},
			prompt({
				sessionId,
				content,
			}: {
				sessionId: string;
				content: { text: string }[];
			}) {
				const text = content[0]?.text ?? "";
				const who = /请「([^」]+)」/.exec(text)?.[1] ?? "?";
				prompts.push({ sessionId, who, text });
				const itemId = `p${++n}`;
				const turnId = `t${n}`;
				const answer = reply(who, text);
				const send = (event: unknown) =>
					sinks.get(sessionId)?.({ v: 1, sessionId, ts: 0, cursor: 0, event });
				setTimeout(() => {
					send({
						type: "item",
						turnId,
						item: { id: itemId, kind: "user_message" },
					});
					send({
						type: "item",
						turnId,
						item: {
							id: `a${itemId}`,
							kind: "agent_message",
							text: answer.text,
						},
					});
					send({
						type: "turn",
						turn: {
							id: turnId,
							status: answer.fail ? "failed" : "completed",
							...(answer.fail ? { error: { message: "模型报错" } } : {}),
						},
					});
				}, answer.delayMs ?? 5);
				return { itemId, queued: false };
			},
		},
	};
	return { chat: chat as unknown as ChatRuntime, sessions, prompts, continued };
}

async function until(
	engine: ReturnType<typeof createRoomEngine>,
	done: (w: WatchResult) => boolean,
	roomId: string | null,
): Promise<WatchResult> {
	let since = -1;
	const deadline = Date.now() + 5000;
	while (Date.now() < deadline) {
		const w = await engine.watch(since, roomId);
		if (done(w)) return w;
		since = w.version;
	}
	throw new Error("timed out");
}

const agent = (nickname: string) => ({
	nickname,
	agentId: "cfg",
	agentLabel: "Claude",
	harness: "claude-acp",
	modelId: null,
	modelLabel: null,
});

test("a parallel round skips a failed speaker and stops once every issue is agreed", async () => {
	const fake = fakeChat((who, prompt) => {
		const round2 = prompt.includes("分歧清单：\n#1");
		if (!round2) {
			if (who === "A")
				return { text: "按故障步去重。\n表态：\n新议题：按故障步去重" };
			if (who === "B") return { text: "", fail: true };
			return { text: "先看数据。", delayMs: 30 };
		}
		return { text: `${who} 同意。\n表态：\n- #1 支持：说得通（证据：x.json）` };
	});
	const engine = createRoomEngine({
		chat: () => fake.chat,
		resolveCwd: () => "/tmp",
		dir: await mkdtemp(join(tmpdir(), "rooms-")),
	});
	const id = await engine.createRoom(
		{
			topic: "去重口径",
			workspaceId: "w",
			hostId: "h",
			organizationId: "o",
			workspaceLabel: "w",
			mode: "random",
			turnOrder: "parallel",
			roundsTarget: 5,
			researchFirst: false,
			members: [agent("A"), agent("B"), agent("C")],
		},
		true,
	);
	const w = await until(engine, (x) => x.room?.status === "paused", id);
	const room = w.room as Room;
	expect(room.pauseReason).toBe("converged");
	expect(room.round).toBe(2);
	expect(room.messages.some((m) => m.text.includes("「B」这次发言失败"))).toBe(
		true,
	);
	// Everyone in round 1 got the same record: nobody saw A's answer.
	const round1 = fake.prompts.slice(0, 3);
	expect(round1.every((p) => !p.text.includes("按故障步去重。"))).toBe(true);
	expect(room.issues?.[0]?.text).toBe("按故障步去重");
	expect(Object.keys(room.issues?.[0]?.stances ?? {})).toHaveLength(3);
	const speech = room.messages.find((m) => m.label === "A" && m.round === 1);
	expect(speech?.text).toBe("按故障步去重。");
	expect(speech?.stances).toEqual([{ issue: null, text: "按故障步去重" }]);
});

test("after a host restart a running room carries on with its sessions brought back", async () => {
	const dir = await mkdtemp(join(tmpdir(), "rooms-"));
	const fake = fakeChat((who) => ({ text: `${who} 说完了` }));
	fake.sessions.set("old-a", { live: false });
	fake.sessions.set("old-b", { live: false });
	const member = (id: string, nickname: string): RoomMember => ({
		...agent(nickname),
		id,
		color: 0,
		sessionId: `old-${id}`,
		seenSeq: 0,
		introDone: true,
		removed: false,
	});
	const room: Room = {
		id: "room-0001",
		topic: "话题",
		workspaceId: "w",
		hostId: "h",
		organizationId: "o",
		workspaceLabel: "w",
		mode: "random",
		turnOrder: "sequential",
		status: "running",
		pauseReason: null,
		round: 1,
		roundsTarget: 1,
		costUsd: 0,
		members: [member("a", "A"), member("b", "B")],
		messages: [
			{
				id: "m1",
				seq: 1,
				role: "round",
				text: "第 1 轮",
				status: "done",
				round: 1,
				createdAt: 0,
			},
			{
				id: "m2",
				seq: 2,
				role: "member",
				memberId: "a",
				label: "A",
				text: "我先",
				status: "done",
				round: 1,
				createdAt: 0,
			},
			{
				id: "m3",
				seq: 3,
				role: "member",
				memberId: "b",
				label: "B",
				text: "说到一",
				status: "streaming",
				round: 1,
				createdAt: 0,
			},
		],
		createdAt: 0,
		updatedAt: 0,
	};
	await writeFile(join(dir, `${room.id}.json`), JSON.stringify(room));
	const engine = createRoomEngine({
		chat: () => fake.chat,
		resolveCwd: () => "/tmp",
		dir,
	});
	await engine.load();
	const w = await until(
		engine,
		(x) => x.room?.status === "paused" && x.room.pauseReason === "rounds",
		room.id,
	);
	const after = w.room as Room;
	expect(after.messages.find((m) => m.id === "m3")?.status).toBe("interrupted");
	expect(
		after.messages.some((m) => m.text === "主机重启过，讨论自动继续"),
	).toBe(true);
	// Only B, whose speech was cut off, speaks again, in its own session.
	expect(fake.prompts.map((p) => p.who)).toEqual(["B"]);
	expect(fake.continued).toEqual(["old-b"]);
	expect(after.messages.at(-2)?.text).toBe("B 说完了");
});
