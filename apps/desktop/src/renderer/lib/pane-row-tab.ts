import type { CreatePaneInput, LayoutNode, Pane, Tab } from "@superset/panes";

/** Panes side by side in equal columns, left to right. */
export function rowLayout(paneIds: readonly string[]): LayoutNode {
	const [first, ...rest] = paneIds;
	if (first === undefined) throw new Error("rowLayout needs a pane");
	const leaf: LayoutNode = { type: "pane", paneId: first };
	if (rest.length === 0) return leaf;
	return {
		type: "split",
		direction: "horizontal",
		first: leaf,
		second: rowLayout(rest),
		splitPercentage: 100 / paneIds.length,
	};
}

/** One tab holding the panes as equal columns; the first one is active. */
export function rowTab<TData>(
	panes: readonly CreatePaneInput<TData>[],
	titleOverride?: string,
): Tab<TData> {
	const built: Pane<TData>[] = panes.map((pane) => ({
		...pane,
		id: `pane-${crypto.randomUUID()}`,
	}));
	return {
		id: `tab-${crypto.randomUUID()}`,
		...(titleOverride ? { titleOverride } : {}),
		createdAt: Date.now(),
		activePaneId: built[0]?.id ?? null,
		layout: rowLayout(built.map((pane) => pane.id)),
		panes: Object.fromEntries(built.map((pane) => [pane.id, pane])),
	};
}
