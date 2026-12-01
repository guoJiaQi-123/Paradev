import type { MouseEvent } from "react";
import { appUrl } from "@/lib/app-url";
import type { RowLinkComponent } from "./RowLink.types";

const opensElsewhere = (event: MouseEvent) =>
	event.button !== 0 ||
	event.metaKey ||
	event.ctrlKey ||
	event.shiftKey ||
	event.altKey;

/**
 * A real link around the row, so ⌘-click, middle-click and Copy Link Address
 * work. A plain click stays in the app: the anchor's own navigation is
 * cancelled and the row's press handler runs.
 * On coarse-pointer touch devices (iOS Safari), `<a style="display:contents">`
 * is known to break hit-testing and tap propagation on nested buttons, so render
 * the row directly.
 */
function hasCoarseOrTouchPointer(): boolean {
	if (typeof window === "undefined") return false;
	if (typeof navigator !== "undefined" && navigator.maxTouchPoints > 0) {
		return true;
	}
	return (
		typeof window.matchMedia === "function" &&
		(window.matchMedia("(pointer: coarse)").matches ||
			window.matchMedia("(any-pointer: coarse)").matches)
	);
}

export const RowLink: RowLinkComponent = ({ href, children }) => {
	if (hasCoarseOrTouchPointer()) return children;
	return (
		<a
			href={appUrl(href)}
			style={{ display: "contents", color: "inherit", textDecoration: "none" }}
			onClickCapture={(event) => {
				if (opensElsewhere(event)) event.stopPropagation();
				else event.preventDefault();
			}}
		>
			{children}
		</a>
	);
};
