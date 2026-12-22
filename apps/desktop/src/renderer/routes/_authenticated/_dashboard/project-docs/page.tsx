import { createFileRoute } from "@tanstack/react-router";
import { ProjectDocsPage } from "renderer/components/ProjectDocs/ProjectDocsPage";

export const Route = createFileRoute(
	"/_authenticated/_dashboard/project-docs/",
)({
	component: ProjectDocsRoutePage,
});

function ProjectDocsRoutePage() {
	return <ProjectDocsPage />;
}
