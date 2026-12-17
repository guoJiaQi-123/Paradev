import { toString as mdastToString } from "mdast-util-to-string";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
type MarkdownNode = ReturnType<typeof processor.parse>["children"][number];
type AnyNode = { type: string; children?: AnyNode[] };

const TO_STRING = { includeHtml: false, includeImageAlt: false };
/** KaTeX renders a formula as glyphs, so its source is nothing a reader can find. */
const MATH_TYPES = new Set(["inlineMath", "math"]);

/** Inline markup nests, so a formula inside bold or a link drops out too. */
function inlineText(node: AnyNode): string {
	if (MATH_TYPES.has(node.type)) return "";
	if (node.children) return node.children.map(inlineText).join("");
	return mdastToString(node, TO_STRING);
}

function blockText(node: MarkdownNode): string {
	if (MATH_TYPES.has(node.type)) return "";
	switch (node.type) {
		case "paragraph":
		case "heading":
		case "tableCell":
			return inlineText(node);
		case "code":
			return mdastToString(node, TO_STRING);
		default:
			return "children" in node ? node.children.map(blockText).join("\n") : "";
	}
}

export function markdownText(text: string): string {
	return processor.parse(text).children.map(blockText).join("\n");
}
