import {
	type LinkAction,
	type ModifierEvent,
	type TierMode,
	tierFor,
	type UrlLinkAction,
} from "renderer/lib/clickPolicy";

interface LinkClickEvent extends ModifierEvent {
	button: number;
	target: EventTarget | null;
}

interface LinkClickContext {
	getAction: UrlLinkAction;
	mode: TierMode;
	editable: boolean;
}

type ResolvedLinkClick =
	| { kind: "none" }
	| { kind: "unbound" }
	| { kind: "open"; url: string; action: LinkAction };

const WEB_URL = /^https?:\/\//i;

export function resolveLinkClick(
	event: LinkClickEvent,
	{ getAction, mode, editable }: LinkClickContext,
): ResolvedLinkClick {
	if (event.button !== 0) return { kind: "none" };
	const target = event.target as HTMLElement | null;
	const href = target?.closest?.("a")?.getAttribute("href");
	if (!href || !WEB_URL.test(href)) return { kind: "none" };
	// In an editor the plain click places the caret, whatever the link map says.
	if (editable && tierFor(event, mode) === "plain") return { kind: "unbound" };
	const action = getAction(event, href);
	if (action === null) return { kind: "unbound" };
	return { kind: "open", url: href, action };
}
