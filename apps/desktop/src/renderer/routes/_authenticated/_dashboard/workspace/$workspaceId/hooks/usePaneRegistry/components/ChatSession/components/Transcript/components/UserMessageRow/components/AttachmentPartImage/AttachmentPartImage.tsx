import type { AttachmentPart } from "../../../../../../../../utils/sendAttachmentsToWorkspace";
import { useChatPaneActions } from "../../../../../../providers/ChatPaneActionsProvider";
import { AttachmentThumbnail } from "./components/AttachmentThumbnail";
import { HostAttachmentPartImage } from "./components/HostAttachmentPartImage";

export function AttachmentPartImage({
	galleryId,
	part,
}: {
	galleryId: string;
	part: AttachmentPart;
}) {
	const { workspaceId } = useChatPaneActions();
	if (!workspaceId)
		return (
			<AttachmentThumbnail galleryId={galleryId} hostRead={null} part={part} />
		);
	return <HostAttachmentPartImage galleryId={galleryId} part={part} />;
}
