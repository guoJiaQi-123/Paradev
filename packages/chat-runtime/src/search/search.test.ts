import { describe, expect, it } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { chatJournal, chatSessionsLocal } from "../db";
import { createBunChatDb } from "../testing/testRuntime";
import { likePattern, messageHitsSql, searchSessions } from "./search";

function chatDb() {
	const db = createBunChatDb({
		dataDir: mkdtempSync(join(tmpdir(), "chat-search-")),
	});
	let seq = 0;
	const session = (sessionId: string, title: string | null) =>
		db
			.insert(chatSessionsLocal)
			.values({
				sessionId,
				scopeId: `ws-${sessionId}`,
				harness: "codex-acp",
				epoch: "e1",
				status: "idle",
				title,
				updatedAt: seq,
			})
			.run();
	const item = (sessionId: string, item: Record<string, unknown>) =>
		db
			.insert(chatJournal)
			.values({
				sessionId,
				epoch: "e1",
				seq: ++seq,
				ts: seq,
				eventJson: JSON.stringify({ type: "item", item }),
			})
			.run();
	return { db, session, item };
}

describe("searchSessions", () => {
	it("finds titles and messages, but not tool output", () => {
		const { db, session, item } = chatDb();
		session("titled", "飞书推送修复");
		session("asked", null);
		item("asked", {
			kind: "user_message",
			content: [{ type: "text", text: "帮我看下\n飞书卡片为什么误推" }],
		});
		session("replied", "别的事");
		item("replied", {
			id: "msg-1",
			kind: "agent_message",
			text: "已经改好飞书那版",
		});
		session("tool", "工具");
		item("tool", { kind: "tool_call", output: "飞书" });

		const hits = searchSessions(db, " 飞书 ", 10);
		expect(hits.map((hit) => [hit.sessionId, hit.snippet, hit.itemId])).toEqual(
			[
				["titled", undefined, undefined],
				["replied", "已经改好飞书那版", "msg-1"],
				["asked", "帮我看下 飞书卡片为什么误推", undefined],
			],
		);
	});

	it("reads messages through the partial index", () => {
		const { db } = chatDb();
		const plan = db.all<{ detail: string }>(
			sql`explain query plan ${messageHitsSql(likePattern("x"))}`,
		);
		expect(plan.map((row) => row.detail).join("\n")).toContain(
			"USING INDEX chat_journal_message_idx",
		);
	});
});
