import { useMemo } from "react";
import type { LinkTierMap } from "../types";
import { buildPolicy, type ClickPolicy } from "./policy";

/** Pull request links in a workspace: plain click opens GitHub, modifier clicks open the PR pane. */
export const PULL_REQUEST_LINKS: LinkTierMap = {
	plain: "external",
	shift: "newTab",
	meta: "pane",
	metaShift: "external",
};

export function usePullRequestLinkPolicy(): ClickPolicy {
	return useMemo(() => buildPolicy(PULL_REQUEST_LINKS, "url", "4-tier"), []);
}
