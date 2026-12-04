import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { SessionSplitView } from "renderer/routes/_authenticated/_dashboard/components/SessionTabs/SessionSplitView";
import { parseSplitIds } from "renderer/routes/_authenticated/_dashboard/components/SessionTabs/sessionSplit";

export const Route = createFileRoute(
	"/_authenticated/_dashboard/sessions-split/",
)({
	validateSearch: (search: Record<string, unknown>): { ids?: string } => ({
		ids: typeof search.ids === "string" ? search.ids : undefined,
	}),
	component: SessionSplitPage,
});

function SessionSplitPage() {
	const { ids } = Route.useSearch();
	const parsed = useMemo(() => parseSplitIds(ids), [ids]);
	return <SessionSplitView ids={parsed} />;
}
