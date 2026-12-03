import { workspaceTrpc } from "@superset/workspace-client";
import { useCallback } from "react";
import { useChatPaneActions } from "../../../../../../../../providers/ChatPaneActionsProvider";
import {
	type HostAttachmentRead,
	useAttachmentSource,
} from "../../../../../../hooks/useAttachmentSource";
import { useChatImageSource } from "../../../../../../hooks/useChatImageSource";
import type { GalleryImage } from "../../../../../../utils/galleryImages";

function PrefetchPathImage({
	image,
}: {
	image: Extract<GalleryImage, { kind?: "path" }>;
}) {
	useChatImageSource(image, { full: true });
	return null;
}

function PrefetchPartImage({
	image,
}: {
	image: Extract<GalleryImage, { kind: "part" }>;
}) {
	const { workspaceId } = useChatPaneActions();
	const host = workspaceTrpc.useUtils().client;
	const hostRead = useCallback<HostAttachmentRead>(
		(attachmentId) => host.attachments.read.query({ attachmentId }),
		[host],
	);
	useAttachmentSource(image.part, workspaceId ? hostRead : null, {
		full: true,
	});
	return null;
}

/** Pulls an image's bytes into the query cache so stepping to it is instant. */
export function PrefetchChatImage({ image }: { image: GalleryImage }) {
	if (image.kind === "part") return <PrefetchPartImage image={image} />;
	return <PrefetchPathImage image={image} />;
}
