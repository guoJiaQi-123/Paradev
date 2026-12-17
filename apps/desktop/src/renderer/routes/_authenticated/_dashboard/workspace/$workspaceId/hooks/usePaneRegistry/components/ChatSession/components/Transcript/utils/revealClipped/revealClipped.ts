type Edges = { left: number; right: number };

export type ClippedScroll = {
	element: HTMLElement;
	scrollLeft: number;
	textOverflow: string;
};

/** How far a box must scroll sideways for `hit` to sit inside it, clear of its edges. */
export function clipOffset(hit: Edges, box: Edges, margin: number): number {
	const room = Math.max(0, Math.min(margin, (box.right - box.left) / 4));
	const left = box.left + room;
	const right = box.right - room;
	if (hit.right - hit.left > right - left) return hit.left - left;
	if (hit.left < left) return hit.left - left;
	if (hit.right > right) return hit.right - right;
	return 0;
}

function parentAcross(element: Element): Element | null {
	const parent = element.parentElement;
	if (parent) return parent;
	const tree = element.getRootNode();
	return tree instanceof ShadowRoot ? tree.host : null;
}

/**
 * Scrolls each box that clips the hit, so a match past an ellipsis or off the
 * end of a code line comes into view. An ellipsis stands for text the browser
 * never paints, so it goes while the box is scrolled. Returns where the boxes
 * were.
 */
export function revealClipped(
	range: Range,
	viewport: Element,
	margin: number,
): ClippedScroll[] {
	const start = range.startContainer;
	const from =
		start.nodeType === Node.ELEMENT_NODE
			? (start as Element)
			: start.parentElement;
	const moved: ClippedScroll[] = [];
	for (
		let element: Element | null = from;
		element && element !== viewport;
		element = parentAcross(element)
	) {
		if (!(element instanceof HTMLElement)) continue;
		if (element.scrollWidth <= element.clientWidth) continue;
		const offset = clipOffset(
			range.getBoundingClientRect(),
			element.getBoundingClientRect(),
			margin,
		);
		if (offset === 0) continue;
		moved.push({
			element,
			scrollLeft: element.scrollLeft,
			textOverflow: element.style.textOverflow,
		});
		element.style.textOverflow = "clip";
		element.scrollLeft += offset;
	}
	return moved;
}

export function restoreClipped(moved: readonly ClippedScroll[]): void {
	for (const { element, scrollLeft, textOverflow } of moved) {
		element.scrollLeft = scrollLeft;
		element.style.textOverflow = textOverflow;
	}
}
