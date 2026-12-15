import { join } from "node:path";
import { resolveAppHomeDir } from "@superset/agent-setup/paths";
import { PersistedMap } from "./persisted-map";

export interface SeenMark {
	terminalId: string;
	/** Host clock: the last agent event the person saw. */
	at: number;
}

/**
 * terminalId → the last agent event a person saw on any device, so the
 * desktop and the phone agree on which sessions still wait for review.
 */
export class SeenMarks {
	private readonly marks: PersistedMap<number>;

	constructor(
		file: string,
		private readonly now: () => number = Date.now,
	) {
		this.marks = new PersistedMap(
			file,
			(value): value is number => typeof value === "number",
		);
	}

	get(terminalId: string): number | null {
		return this.marks.get(terminalId) ?? null;
	}

	/** True when a mark moved forward. Marks never move back. */
	mark(marks: readonly SeenMark[]): boolean {
		const limit = this.now();
		let changed = false;
		for (const { terminalId, at } of marks) {
			const next = Math.min(at, limit);
			if ((this.marks.get(terminalId) ?? 0) >= next) continue;
			this.marks.set(terminalId, next);
			changed = true;
		}
		return changed;
	}

	withSeenAt<T extends { terminalId: string }>(
		bindings: readonly T[],
	): (T & { seenAt: number | null })[] {
		return bindings.map((binding) => ({
			...binding,
			seenAt: this.get(binding.terminalId),
		}));
	}

	flush(): void {
		this.marks.flush();
	}
}

export const seenMarks = new SeenMarks(
	join(resolveAppHomeDir(), "seen-marks.json"),
);
