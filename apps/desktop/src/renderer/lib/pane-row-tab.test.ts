import { describe, expect, test } from "bun:test";
import { rowLayout, rowTab } from "./pane-row-tab";

/** Each column's share of the row, read back out of the nested splits. */
function widths(node: ReturnType<typeof rowLayout>, share = 100): number[] {
	if (node.type === "pane") return [share];
	expect(node.direction).toBe("horizontal");
	const firstShare = (share * (node.splitPercentage ?? 50)) / 100;
	return [
		...widths(node.first, firstShare),
		...widths(node.second, share - firstShare),
	];
}

describe("row tab", () => {
	test("columns come out equal for any count", () => {
		for (const count of [1, 2, 3, 4, 6]) {
			const ids = Array.from({ length: count }, (_, i) => `p${i}`);
			for (const width of widths(rowLayout(ids)))
				expect(width).toBeCloseTo(100 / count);
		}
	});

	test("a tab keeps pane order and makes the first one active", () => {
		const tab = rowTab(
			[
				{ kind: "chat", data: { n: 1 } },
				{ kind: "chat", data: { n: 2 } },
			],
			"模型对战",
		);
		const ids = Object.keys(tab.panes);
		expect(ids).toHaveLength(2);
		expect(tab.activePaneId).toBe(ids[0] ?? "");
		expect(tab.titleOverride).toBe("模型对战");
		expect(tab.layout).toEqual(rowLayout(ids));
		expect(tab.panes[ids[1] ?? ""]?.data).toEqual({ n: 2 });
	});
});
