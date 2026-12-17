export type MarkdownNode = {
	type: string;
	value?: string;
	children?: MarkdownNode[];
};

/**
 * A shell variable (`$PATH`) or an amount (`$5`) opens what `remark-math` then
 * closes at the next dollar, swallowing the prose between them. Either one
 * reads as text again.
 */
const PROSE = /^(?:[A-Z_][A-Z0-9_]+|\d)/;

function isProse(node: MarkdownNode): boolean {
	return (
		node.type === "inlineMath" &&
		typeof node.value === "string" &&
		PROSE.test(node.value)
	);
}

function visit(node: MarkdownNode): MarkdownNode {
	if (isProse(node)) return { type: "text", value: `$${node.value}$` };
	if (node.children) node.children = node.children.map(visit);
	return node;
}

/** Runs after `remark-math`, which has no say in what a lone dollar means. */
export function remarkProseDollars() {
	return (tree: MarkdownNode): void => {
		visit(tree);
	};
}
