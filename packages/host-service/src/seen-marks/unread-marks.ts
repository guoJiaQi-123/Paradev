import { join } from "node:path";
import { resolveAppHomeDir } from "@superset/agent-setup/paths";
import { PersistedMap } from "./persisted-map";

export interface UnreadMark {
	unread: boolean;
	/** Host clock: when a person last marked the workspace read or unread. */
	at: number;
}

const isUnreadMark = (value: unknown): value is UnreadMark =>
	typeof value === "object" &&
	value !== null &&
	typeof (value as UnreadMark).unread === "boolean" &&
	typeof (value as UnreadMark).at === "number";

/** workspaceId → the last manual read or unread mark, from any device. */
export class UnreadMarks {
	private readonly marks: PersistedMap<UnreadMark>;

	constructor(
		file: string,
		private readonly now: () => number = Date.now,
	) {
		this.marks = new PersistedMap(file, isUnreadMark);
	}

	list(): Record<string, UnreadMark> {
		return this.marks.toObject();
	}

	set(
		workspaceId: string,
		unread: boolean,
	): { mark: UnreadMark; changed: boolean } {
		const previous = this.marks.get(workspaceId);
		if (previous?.unread === unread) return { mark: previous, changed: false };
		const mark = {
			unread,
			at: Math.max(this.now(), (previous?.at ?? 0) + 1),
		};
		this.marks.set(workspaceId, mark);
		return { mark, changed: true };
	}

	flush(): void {
		this.marks.flush();
	}
}

export const unreadMarks = new UnreadMarks(
	join(resolveAppHomeDir(), "unread-marks.json"),
);
