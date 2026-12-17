import { textMatches } from "../textMatches";
import type { FindMatch } from "../transcriptFind";

/** Marks the element that renders an item's searchable text; its value is the item id. */
export const FIND_ITEM_ATTRIBUTE = "data-find-item";

const MATCH_HIGHLIGHT = "chat-search-matches";
const CURRENT_HIGHLIGHT = "chat-search-active";
const RANGE_CAP = 1000;
const SKIP_SELECTOR = "[hidden], [aria-hidden='true'], [data-find-skip]";
/** A shadow tree takes its highlight colors from its own sheet, not the document's. */
const SHADOW_STYLES = `::highlight(${MATCH_HIGHLIGHT}){background-color:var(--highlight-match)}::highlight(${CURRENT_HIGHLIGHT}){background-color:var(--highlight-active)}`;
const BLOCK_TAGS = new Set([
	"blockquote",
	"dd",
	"div",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"li",
	"p",
	"pre",
	"table",
	"td",
	"th",
	"tr",
]);

type TextRun = {
	text: string;
	nodes: { node: Text; start: number }[];
	block: Node;
};

export type HighlightPlan = {
	ranges: Range[];
	current: Range | null;
	currentElement: Element | null;
	/** Shadow trees holding a hit, which need their own highlight styles. */
	shadowRoots: ShadowRoot[];
};

export function supportsHighlights(): boolean {
	return (
		typeof CSS !== "undefined" &&
		typeof Highlight !== "undefined" &&
		Boolean(CSS.highlights)
	);
}

function blockOf(element: Element, scope: Node): Node {
	for (
		let current: Element | null = element;
		current && current !== scope;
		current = current.parentElement
	) {
		if (BLOCK_TAGS.has(current.localName)) return current;
	}
	return scope;
}

/** `closest` stops at a shadow boundary, so each tree is searched in turn. */
function skipped(element: Element): boolean {
	for (let current: Element | null = element; current; ) {
		if (current.closest(SKIP_SELECTOR)) return true;
		const tree = current.getRootNode();
		current = tree instanceof ShadowRoot ? tree.host : null;
	}
	return false;
}

function collectRuns(scope: Element | ShadowRoot, runs: TextRun[]): void {
	const document = scope.ownerDocument;
	if (!document) return;
	const walker = document.createTreeWalker(
		scope,
		NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
	);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		if (node.nodeType === Node.ELEMENT_NODE) {
			const tree = (node as Element).shadowRoot;
			if (tree) collectRuns(tree, runs);
			continue;
		}
		const text = node as Text;
		const parent = text.parentElement;
		if (!text.data || !parent) continue;
		if (skipped(parent)) continue;
		const block = blockOf(parent, scope);
		let run = runs.at(-1);
		if (!run || run.block !== block) {
			run = { text: "", nodes: [], block };
			runs.push(run);
		}
		run.nodes.push({ node: text, start: run.text.length });
		run.text += text.data;
	}
}

/**
 * Text nodes joined per block, so a hit can cross inline markup but not a
 * paragraph. A code fence renders in a shadow tree, which is searched too.
 */
function textRuns(root: Element): TextRun[] {
	const runs: TextRun[] = [];
	collectRuns(root, runs);
	return runs;
}

function nodeAt(run: TextRun, offset: number) {
	return run.nodes.findLast((entry) => entry.start <= offset);
}

function rangeIn(run: TextRun, from: number, to: number): Range | null {
	const start = nodeAt(run, from);
	const end = nodeAt(run, to - 1);
	if (!start || !end) return null;
	const range = start.node.ownerDocument.createRange();
	range.setStart(start.node, from - start.start);
	range.setEnd(end.node, to - end.start);
	return range;
}

export function textRanges(root: Element, needle: string): Range[] {
	if (!needle) return [];
	const ranges: Range[] = [];
	for (const run of textRuns(root)) {
		for (const { start, end } of textMatches(run.text, needle)) {
			const range = rangeIn(run, start, end);
			if (range) ranges.push(range);
		}
	}
	return ranges;
}

/**
 * Every hit under `root`, and the one the find bar points at: the current
 * match's occurrence within its item, clamped when the rendered text has fewer
 * hits than the data did.
 */
export function collectHighlights(
	root: Element,
	needle: string,
	current: FindMatch | null,
): HighlightPlan {
	const ranges: Range[] = [];
	const currentRanges: Range[] = [];
	let currentElement: Element | null = null;
	for (const element of root.querySelectorAll(`[${FIND_ITEM_ATTRIBUTE}]`)) {
		const found = textRanges(element, needle);
		if (ranges.length < RANGE_CAP) {
			ranges.push(...found.slice(0, RANGE_CAP - ranges.length));
		}
		if (
			current &&
			element.getAttribute(FIND_ITEM_ATTRIBUTE) === current.itemId
		) {
			currentElement ??= element;
			currentRanges.push(...found);
		}
	}
	const currentRange =
		current && currentRanges.length > 0
			? (currentRanges[
					Math.min(current.occurrence, currentRanges.length - 1)
				] ?? null)
			: null;
	const shadowRoots = new Set<ShadowRoot>();
	for (const range of ranges) {
		const tree = range.startContainer.getRootNode();
		if (tree instanceof ShadowRoot) shadowRoots.add(tree);
	}
	return {
		ranges,
		current: currentRange,
		currentElement,
		shadowRoots: [...shadowRoots],
	};
}

const shadowStyles = new Map<ShadowRoot, HTMLStyleElement>();

function syncShadowStyles(roots: readonly ShadowRoot[]): void {
	const wanted = new Set(roots);
	for (const [tree, style] of shadowStyles) {
		if (wanted.has(tree)) continue;
		style.remove();
		shadowStyles.delete(tree);
	}
	for (const tree of wanted) {
		if (shadowStyles.get(tree)?.isConnected) continue;
		const style = tree.ownerDocument.createElement("style");
		style.textContent = SHADOW_STYLES;
		tree.appendChild(style);
		shadowStyles.set(tree, style);
	}
}

export function paintHighlights(plan: HighlightPlan): void {
	if (!supportsHighlights()) return;
	syncShadowStyles(plan.shadowRoots);
	CSS.highlights.set(MATCH_HIGHLIGHT, new Highlight(...plan.ranges));
	if (plan.current) {
		CSS.highlights.set(CURRENT_HIGHLIGHT, new Highlight(plan.current));
	} else {
		CSS.highlights.delete(CURRENT_HIGHLIGHT);
	}
}

export function clearHighlights(): void {
	if (!supportsHighlights()) return;
	syncShadowStyles([]);
	CSS.highlights.delete(MATCH_HIGHLIGHT);
	CSS.highlights.delete(CURRENT_HIGHLIGHT);
}
