import {
	type ChatDb,
	type ChatSessionListEntry,
	JOURNAL_MESSAGE_FILTER,
} from "@superset/chat-runtime";
import { sql } from "drizzle-orm";
import type { ChatMark } from "./chat-marks";

const PREVIEW_CHARS = 120;
const HANDOFF_PREFIX = "Continue the work from a previous ";

export interface ChatOverviewEntry {
	/** One per agent conversation: a reopened chat keeps its key. */
	key: string;
	sessionId: string;
	harness: string;
	harnessSessionId: string | null;
	title: string | null;
	/** The first thing the person asked, for a chat without a title. */
	preview: string | null;
	hasMessages: boolean;
	updatedAt: number;
	closedAt: number | null;
	live: boolean;
	terminalId: string | null;
	archivedAt: number | null;
	pinnedAt: number | null;
}

type SessionRow = Pick<
	ChatSessionListEntry,
	| "sessionId"
	| "harness"
	| "harnessSessionId"
	| "title"
	| "updatedAt"
	| "closedAt"
	| "live"
	| "terminalId"
>;

export const chatKey = (row: {
	harness: string;
	harnessSessionId: string | null;
	sessionId: string;
}): string => `${row.harness}:${row.harnessSessionId ?? row.sessionId}`;

/** Folds the sessions of one agent conversation into one entry, newest first. */
export function buildChatOverview(
	rows: readonly SessionRow[],
	firstPrompts: ReadonlyMap<string, string>,
	markOf: (key: string) => ChatMark | undefined,
): ChatOverviewEntry[] {
	const groups = new Map<string, SessionRow[]>();
	for (const row of rows) {
		const key = chatKey(row);
		groups.set(key, [...(groups.get(key) ?? []), row]);
	}
	const entries: ChatOverviewEntry[] = [];
	for (const [key, group] of groups) {
		const [lead] = [...group].sort(
			(a, b) => Number(b.live) - Number(a.live) || b.updatedAt - a.updatedAt,
		);
		if (!lead) continue;
		const prompt = group
			.map((row) => firstPrompts.get(row.sessionId))
			.find((text) => text !== undefined);
		const mark = markOf(key);
		entries.push({
			key,
			sessionId: lead.sessionId,
			harness: lead.harness,
			harnessSessionId: lead.harnessSessionId,
			title: lead.title ?? group.find((row) => row.title)?.title ?? null,
			preview: prompt ?? null,
			hasMessages: prompt !== undefined,
			updatedAt: Math.max(...group.map((row) => row.updatedAt)),
			closedAt: lead.live ? null : lead.closedAt || null,
			live: lead.live,
			terminalId: lead.terminalId,
			archivedAt: mark?.archivedAt ?? null,
			pinnedAt: mark?.pinnedAt ?? null,
		});
	}
	return entries.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** sessionId → the text of its first user message, whitespace folded. */
export function readFirstPrompts(
	db: ChatDb,
	sessionIds: readonly string[],
): Map<string, string> {
	if (sessionIds.length === 0) return new Map();
	const rows = db.all<{ sessionId: string; text: string | null }>(sql`
		select sessionId, text from (
			select session_id as sessionId,
				substr((
					select group_concat(json_extract(value, '$.text'), ' ')
					from json_each(event_json, '$.item.content')
					where json_extract(value, '$.type') = 'text'
				), 1, 2000) as text,
				row_number() over (partition by session_id order by ts, seq) as rank
			from chat_journal
			where ${sql.raw(JOURNAL_MESSAGE_FILTER)}
				and json_extract(event_json, '$.item.kind') = 'user_message'
				and session_id in (${sql.join(
					sessionIds.map((id) => sql`${id}`),
					sql`, `,
				)})
		)
		where rank = 1
	`);
	return new Map(
		rows.map(({ sessionId, text }) => [sessionId, promptPreview(text ?? "")]),
	);
}

/** A handed-off chat opens on boilerplate; its first quoted question says more. */
export function promptPreview(text: string): string {
	const quoted = text.startsWith(HANDOFF_PREFIX)
		? /-session-context\n(?:User: )?([^\n]+)/.exec(text)?.[1]
		: undefined;
	return (quoted ?? text).replace(/\s+/g, " ").trim().slice(0, PREVIEW_CHARS);
}
