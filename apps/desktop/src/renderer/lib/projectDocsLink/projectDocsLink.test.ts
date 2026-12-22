import { expect, test } from "bun:test";
import { PROJECT_DOCS_URL, parseProjectDocsLink } from "./projectDocsLink";

const DOC = "6f1c2a34-0000-4000-8000-000000000001";
const SPACE = "6f1c2a34-0000-4000-8000-000000000002";

test("reads the report and the space from each link the site hands out", () => {
	expect(parseProjectDocsLink(`${PROJECT_DOCS_URL}/view/${DOC}`)).toEqual({
		doc: DOC,
	});
	expect(
		parseProjectDocsLink(`${PROJECT_DOCS_URL}?project=${SPACE}&doc=${DOC}`),
	).toEqual({ doc: DOC, space: SPACE });
	expect(parseProjectDocsLink(`${PROJECT_DOCS_URL}?project=${SPACE}`)).toEqual({
		space: SPACE,
	});
	expect(parseProjectDocsLink(PROJECT_DOCS_URL)).toEqual({});
});

test("leaves share links and other apps to the browser", () => {
	expect(parseProjectDocsLink(`${PROJECT_DOCS_URL}/share/abc`)).toBeNull();
	expect(parseProjectDocsLink(`${PROJECT_DOCS_URL}0/view/${DOC}`)).toBeNull();
	expect(
		parseProjectDocsLink(`https://example.com/app/app_1/view/${DOC}`),
	).toBeNull();
	expect(parseProjectDocsLink("not a link")).toBeNull();
});
