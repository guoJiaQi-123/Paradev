interface Closable {
	close: () => void;
}

let openRow: Closable | null = null;

/** Only one row shows its actions at a time: opening one closes the last. */
export function rowOpening(row: Closable): void {
	if (openRow !== row) openRow?.close();
	openRow = row;
}

export function rowClosed(row: Closable): void {
	if (openRow === row) openRow = null;
}
