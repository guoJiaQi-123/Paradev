import { createFileRoute } from "@tanstack/react-router";
import { ModelArenaPage } from "renderer/components/ModelArena/ModelArenaPage";

export const Route = createFileRoute("/_authenticated/_dashboard/arena/")({
	component: ModelArenaPage,
});
