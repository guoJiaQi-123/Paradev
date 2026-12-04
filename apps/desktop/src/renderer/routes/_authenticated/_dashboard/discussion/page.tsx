import { createFileRoute } from "@tanstack/react-router";
import { DiscussionRoomPage } from "renderer/components/DiscussionRoom/DiscussionRoomPage";

export const Route = createFileRoute("/_authenticated/_dashboard/discussion/")({
	component: DiscussionRoomPage,
});
