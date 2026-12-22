export const PROJECT_DOCS_URL =
	"https://bytedance.feishuapp.com/app/app_17ht39p2fw7";

export interface ProjectDocsLink {
	doc?: string;
	space?: string;
}

const APP = new URL(PROJECT_DOCS_URL);
const ID = /^[\w-]{1,128}$/;

const plainId = (value: string | null | undefined) =>
	value && ID.test(value) ? value : undefined;

/**
 * The report or space a link to the project docs site names. Null for any
 * other link, and for its share links, which name neither.
 */
export function parseProjectDocsLink(href: string): ProjectDocsLink | null {
	if (!URL.canParse(href)) return null;
	const url = new URL(href);
	if (url.origin !== APP.origin || !url.pathname.startsWith(APP.pathname))
		return null;
	const path = url.pathname.slice(APP.pathname.length);
	const doc = plainId(path.match(/^\/view\/([^/]+)\/?$/)?.[1]);
	if (doc) return { doc };
	if (path !== "" && path !== "/") return null;
	return {
		doc: plainId(url.searchParams.get("doc")),
		space: plainId(url.searchParams.get("project")),
	};
}
