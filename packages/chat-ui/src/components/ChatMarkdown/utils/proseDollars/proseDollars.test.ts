import { expect, test } from "bun:test";
import { type MarkdownNode, remarkProseDollars } from "./proseDollars";

function kept(value: string): string {
	const tree: MarkdownNode = {
		type: "root",
		children: [
			{ type: "paragraph", children: [{ type: "inlineMath", value }] },
		],
	};
	remarkProseDollars()(tree);
	const child = tree.children?.[0]?.children?.[0];
	return `${child?.type}:${child?.value}`;
}

test("gives a shell variable or an amount back as text", () => {
	expect(kept("PATH and ")).toBe("text:$PATH and $");
	expect(kept("5 to ")).toBe("text:$5 to $");
});

test("leaves a formula as math", () => {
	expect(kept("e^{x}")).toBe("inlineMath:e^{x}");
	expect(kept("\\text{PPL} = 2")).toBe("inlineMath:\\text{PPL} = 2");
	expect(kept("x = 5")).toBe("inlineMath:x = 5");
});
