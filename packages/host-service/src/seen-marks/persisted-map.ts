import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const MAX_ENTRIES = 5_000;
const WRITE_DELAY_MS = 2_000;

/** A small JSON-file map. The least recently set entries go first when it is full. */
export class PersistedMap<V> {
	private entries: Map<string, V> | null = null;
	private timer: ReturnType<typeof setTimeout> | null = null;

	constructor(
		private readonly file: string,
		private readonly isValue: (value: unknown) => value is V,
	) {}

	get(key: string): V | undefined {
		return this.load().get(key);
	}

	set(key: string, value: V): void {
		const entries = this.load();
		entries.delete(key);
		entries.set(key, value);
		for (const oldest of entries.keys()) {
			if (entries.size <= MAX_ENTRIES) break;
			entries.delete(oldest);
		}
		this.scheduleWrite();
	}

	delete(key: string): void {
		if (this.load().delete(key)) this.scheduleWrite();
	}

	toObject(): Record<string, V> {
		return Object.fromEntries(this.load());
	}

	flush(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		if (!this.entries) return;
		try {
			mkdirSync(dirname(this.file), { recursive: true });
			const tmp = `${this.file}.${process.pid}.tmp`;
			writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.entries)));
			renameSync(tmp, this.file);
		} catch (error) {
			console.warn("[seen-marks] write failed", error);
		}
	}

	private load(): Map<string, V> {
		if (this.entries) return this.entries;
		this.entries = new Map();
		try {
			const parsed = JSON.parse(readFileSync(this.file, "utf-8"));
			for (const [key, value] of Object.entries(parsed ?? {})) {
				if (this.isValue(value)) this.entries.set(key, value);
			}
		} catch {}
		return this.entries;
	}

	private scheduleWrite(): void {
		if (this.timer) return;
		this.timer = setTimeout(() => this.flush(), WRITE_DELAY_MS);
		this.timer.unref?.();
	}
}
