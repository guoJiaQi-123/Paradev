import { workspaceTrpc } from "@superset/workspace-client";
import { useCallback } from "react";
import type { AttachmentPart } from "../../../../../../../../../../utils/sendAttachmentsToWorkspace";
import type { HostAttachmentRead } from "../../../../../../hooks/useAttachmentSource";
import { AttachmentThumbnail } from "../AttachmentThumbnail";

export function HostAttachmentPartImage({
	galleryId,
	part,
}: {
	galleryId: string;
	part: AttachmentPart;
}) {
	const host = workspaceTrpc.useUtils().client;
	const hostRead = useCallback<HostAttachmentRead>(
		(attachmentId) => host.attachments.read.query({ attachmentId }),
		[host],
	);
	return (
		<AttachmentThumbnail
			galleryId={galleryId}
			hostRead={hostRead}
			part={part}
		/>
	);
}
