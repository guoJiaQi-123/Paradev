import { desc, inArray, type SQL, sql } from "drizzle-orm";
import type { ChatDb, ChatSessionRow } from "../db";
import { chatSessionsLocal, JOURNAL_MESSAGE_FILTER } from "../db";

const SNIPPET_BEFORE = 30;
const SNIPPET_AFTER = 70;

export type SessionSearchHit = Pick<
	ChatSessionRow,
	"sessionId" | "scopeId" | "harness" | "title" | "updatedAt" | "closedAt"
> & {
	/** The newest message that contains the query, cut around the match. */
	snippet?: string;
	/** The item id of the message the snippet comes from. */
	itemId?: string;
};

export function likePattern(needle: string): string {
	return `%${needle.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

export function snippetAround(text: string, needle: string): string {
	const flat = text.replace(/\s+/g, " ").trim();
	const at = Math.max(0, flat.toLowerCase().indexOf(needle.toLowerCase()));
	const start = Math.max(0, at - SNIPPET_BEFORE);
	const end = Math.min(flat.length, at + needle.length + SNIPPET_AFTER);
	return `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`;
}

/** Message texts that match `pattern`, newest first. */
export function messageHitsSql(pattern: string): SQL {
	return sql`
		select session_id as sessionId, item_id as itemId, text from (
			select session_id, ts, json_extract(event_json, '$.item.id') as item_id, case json_extract(event_json, '$.item.kind')
				when 'agent_message' then json_extract(event_json, '$.item.text')
				else (
					select group_concat(json_extract(value, '$.text'), ' ')
					from json_each(event_json, '$.item.content')
					where json_extract(value, '$.type') = 'text'
				)
			end as text
			from chat_journal
			where ${sql.raw(JOURNAL_MESSAGE_FILTER)}
		)
		where text like ${pattern} escape '\\'
		order by ts desc
	`;
}

/** Sessions whose title matches come first, then those whose messages do, newest first. */
export function searchSessions(
	db: ChatDb,
	query: string,
	limit: number,
): SessionSearchHit[] {
	const needle = query.trim();
	if (!needle) return [];
	const pattern = likePattern(needle);
	const messages = db.all<{
		sessionId: string;
		itemId: string | null;
		text: string;
	}>(messageHitsSql(pattern));
	const snippets = new Map<string, { snippet: string; itemId?: string }>();
	for (const { sessionId, itemId, text } of messages) {
		if (!snippets.has(sessionId))
			snippets.set(sessionId, {
				snippet: snippetAround(text, needle),
				...(itemId ? { itemId } : {}),
			});
	}
	const titled = db
		.select()
		.from(chatSessionsLocal)
		.where(sql`${chatSessionsLocal.title} like ${pattern} escape '\\'`)
		.orderBy(desc(chatSessionsLocal.updatedAt))
		.limit(limit)
		.all();
	const titledIds = new Set(titled.map((row) => row.sessionId));
	const contentIds = [...snippets.keys()]
		.filter((id) => !titledIds.has(id))
		.slice(0, Math.max(0, limit - titled.length));
	const contentRows = new Map(
		(contentIds.length > 0
			? db
					.select()
					.from(chatSessionsLocal)
					.where(inArray(chatSessionsLocal.sessionId, contentIds))
					.all()
			: []
		).map((row) => [row.sessionId, row]),
	);
	return [
		...titled,
		...contentIds.flatMap((id) => contentRows.get(id) ?? []),
	].map((row) => {
		const hit = snippets.get(row.sessionId);
		return {
			sessionId: row.sessionId,
			scopeId: row.scopeId,
			harness: row.harness,
			title: row.title,
			updatedAt: row.updatedAt,
			closedAt: row.closedAt,
			...hit,
		};
	});
}
