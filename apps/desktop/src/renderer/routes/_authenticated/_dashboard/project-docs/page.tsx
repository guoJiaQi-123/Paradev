import { createFileRoute } from "@tanstack/react-router";
import { ProjectDocsPage } from "renderer/components/ProjectDocs/ProjectDocsPage";
import type { ProjectDocsLink } from "renderer/lib/projectDocsLink";

const text = (value: unknown) =>
	typeof value === "string" && value ? value : undefined;

export const Route = createFileRoute(
	"/_authenticated/_dashboard/project-docs/",
)({
	component: ProjectDocsRoutePage,
	validateSearch: (raw: Record<string, unknown>): ProjectDocsLink => ({
		doc: text(raw.doc),
		space: text(raw.space),
	}),
});

function ProjectDocsRoutePage() {
	const link = Route.useSearch();
	return <ProjectDocsPage key={`${link.space}:${link.doc}`} link={link} />;
}
