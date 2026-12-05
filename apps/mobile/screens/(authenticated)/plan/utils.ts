/** YYYY-MM-DD shifted by whole days, calendar-wise. */
export function shiftDate(date: string, days: number): string {
	const [y, m, d] = date.split("-").map(Number);
	const t = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1) + days * 864e5);
	return t.toISOString().slice(0, 10);
}
