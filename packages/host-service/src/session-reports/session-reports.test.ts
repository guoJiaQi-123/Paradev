import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type ChatRuntime,
	FakeHarness,
	HOST_STOPPED,
	type ScriptedEvent,
} from "@superset/chat-runtime";
import {
	agentMessage,
	createTestRuntime,
	turn,
	waitFor,
} from "@superset/chat-runtime/testing";
import {
	createSessionReports,
	type SessionReport,
	type SessionReports,
} from "./session-reports";

const answer = (id: string, text: string): ScriptedEvent[] => [
	{ kind: "turn", turn: turn(id) },
	{ kind: "item", item: agentMessage(`${id}-reply`, text), turnId: id },
	{ kind: "turn", turn: turn(id, { status: "completed" }) },
	{ kind: "session", session: { status: "idle" } },
];

let runtime: ChatRuntime;
let reports: SessionReports;
let file: string;
let harnesses: Map<string, FakeHarness>;
let scripts: Record<string, ScriptedEvent[][]>;
let restarted: string[];

function open(name: string): string {
	return runtime.commands.createSession({
		commandId: randomUUID(),
		scopeId: name,
		harness: "claude-acp",
		cwd: "/tmp",
	}).sessionId;
}

function ask(sessionId: string, text: string): void {
	runtime.commands.prompt({
		commandId: randomUUID(),
		sessionId,
		clientId: randomUUID(),
		content: [{ type: "text", text }],
	});
}

function delegate(parent: string, child: string, text: string): void {
	const askedSeq = runtime.journal.cursor(child).seq;
	ask(child, text);
	reports.expect({
		parentSessionId: parent,
		childSessionId: child,
		workspaceId: "worker-workspace",
		askedSeq,
		prompt: text,
	});
}

const received = (name: string) =>
	(harnesses.get(name)?.prompted ?? []).map((content) =>
		content.map((part) => (part.type === "text" ? part.text : "")).join(""),
	);

function newReports(): SessionReports {
	return createSessionReports({
		file,
		chat: () => runtime,
		restart: async (session) => {
			restarted.push(session.sessionId);
			return { sessionId: open("parent") };
		},
	});
}

beforeEach(() => {
	harnesses = new Map();
	scripts = {};
	restarted = [];
	file = join(mkdtempSync(join(tmpdir(), "session-reports-")), "reports.json");
	runtime = createTestRuntime({
		onAppend: (envelope) => reports.note(envelope),
		harnesses: new Map([
			[
				"claude-acp",
				(options) => {
					const harness = new FakeHarness({
						start: [{ kind: "session", session: { status: "idle" } }],
						turns: scripts[options.scopeId] ?? [],
					});
					harnesses.set(options.scopeId, harness);
					return harness;
				},
			],
		]),
	});
	reports = newReports();
});
afterEach(async () => {
	await runtime.dispose();
});

describe("session reports", () => {
	test("a worker's answer starts a turn in the idle chat that asked", async () => {
		scripts.worker = [answer("w1", "All tests pass.")];
		scripts.parent = [answer("p1", "Thanks.")];
		const parent = open("parent");
		delegate(parent, open("worker"), "Fix the login test\nand run it");

		await waitFor(() => received("parent").length === 1);
		expect(received("parent")[0]).toContain("Fix the login test (done)");
		expect(received("parent")[0]).toContain("All tests pass.");
		expect(received("parent")[0]).toContain("No other worker owes you");
		expect(reports.list(parent)).toMatchObject([
			{ state: "done", deliveredAt: expect.any(Number) },
		]);
	});

	test("answers that arrive while the asker works come as one message after its turn", async () => {
		const [start, reply, ...end] = answer("p1", "Both are on it.");
		if (!start || !reply || !end[0]) throw new Error("script");
		scripts.parent = [
			[start, reply, { ...end[0], delayMs: 60 }, ...end.slice(1)],
			answer("p2", "Merged."),
		];
		scripts["worker-a"] = [answer("a1", "A is ready.")];
		scripts["worker-b"] = [answer("b1", "B is ready.")];
		const parent = open("parent");
		ask(parent, "split this up");
		delegate(parent, open("worker-a"), "Part A");
		delegate(parent, open("worker-b"), "Part B");

		await waitFor(() => received("parent").length === 2);
		expect(received("parent")[1]).toContain("A is ready.");
		expect(received("parent")[1]).toContain("B is ready.");
	});

	test("after a restart, an answer nobody got yet restarts the asker, once", async () => {
		scripts.worker = [answer("w1", "Done before the crash.")];
		scripts.parent = [answer("p1", "Thanks.")];
		const parent = open("parent");
		const child = open("worker");
		ask(child, "Work");
		await waitFor(() => runtime.live.get(child)?.state.status === "idle");
		await runtime.commands.closeSession({ sessionId: parent });
		const owed: SessionReport = {
			parentSessionId: parent,
			childSessionId: child,
			workspaceId: "worker-workspace",
			title: "Work",
			askedSeq: 0,
			askedAt: 1,
			state: "working",
		};
		writeFileSync(file, JSON.stringify({ [`${parent}:${child}`]: owed }));

		reports = newReports();
		expect(reports.load()).toEqual([child]);
		await waitFor(() => received("parent").length === 1);
		expect(received("parent")[0]).toContain("Done before the crash.");

		reports = newReports();
		expect(reports.load()).toEqual([]);
		expect(restarted).toEqual([parent]);
	});

	test("a turn the host's own stop cut off is not an answer", async () => {
		scripts.worker = [
			[
				{ kind: "turn", turn: turn("w1") },
				{
					kind: "turn",
					turn: turn("w1", { status: "interrupted", error: HOST_STOPPED }),
				},
				{ kind: "session", session: { status: "idle" } },
			],
			answer("w2", "Finished after the restart."),
		];
		scripts.parent = [answer("p1", "Thanks.")];
		const parent = open("parent");
		const child = open("worker");
		delegate(parent, child, "Work");
		await waitFor(() => runtime.live.get(child)?.state.status === "idle");
		expect(reports.list(parent)).toMatchObject([{ state: "working" }]);

		ask(child, "Continue");
		await waitFor(() => received("parent").length === 1);
		expect(received("parent")[0]).toContain("Finished after the restart.");
	});
});
