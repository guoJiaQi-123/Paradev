import { join } from "node:path";
import { resolveAppHomeDir } from "@superset/agent-setup/paths";
import { PersistedMap } from "../seen-marks";

export interface ChatMark {
	archivedAt?: number;
	pinnedAt?: number;
}

const isChatMark = (value: unknown): value is ChatMark =>
	typeof value === "object" && value !== null;

/** Chat key → the archive and pin marks a person set, from any device. */
export class ChatMarks {
	private readonly marks: PersistedMap<ChatMark>;

	constructor(
		file: string,
		private readonly now: () => number = Date.now,
	) {
		this.marks = new PersistedMap(file, isChatMark);
	}

	get(key: string): ChatMark | undefined {
		return this.marks.get(key);
	}

	/** True when a mark changed. Archiving a chat unpins it. */
	set(
		keys: readonly string[],
		change: { archived?: boolean; pinned?: boolean },
	): boolean {
		let changed = false;
		for (const key of keys) {
			const previous = this.marks.get(key) ?? {};
			const next: ChatMark = { ...previous };
			if (change.archived === true) {
				next.archivedAt = previous.archivedAt ?? this.now();
				delete next.pinnedAt;
			} else if (change.archived === false) delete next.archivedAt;
			if (change.pinned === true)
				next.pinnedAt = previous.pinnedAt ?? this.now();
			else if (change.pinned === false) delete next.pinnedAt;
			if (
				next.archivedAt === previous.archivedAt &&
				next.pinnedAt === previous.pinnedAt
			)
				continue;
			changed = true;
			if (next.archivedAt === undefined && next.pinnedAt === undefined) {
				this.marks.delete(key);
			} else this.marks.set(key, next);
		}
		return changed;
	}

	flush(): void {
		this.marks.flush();
	}
}

export const chatMarks = new ChatMarks(
	join(resolveAppHomeDir(), "chat-marks.json"),
);
