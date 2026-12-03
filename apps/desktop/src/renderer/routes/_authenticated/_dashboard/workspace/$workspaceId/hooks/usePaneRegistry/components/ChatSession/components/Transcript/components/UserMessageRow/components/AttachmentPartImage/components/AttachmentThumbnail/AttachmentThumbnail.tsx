import { AttachmentFileCard } from "@superset/chat-ui/AttachmentFileCard";
import { useCallback, useState } from "react";
import type { AttachmentPart } from "../../../../../../../../../../utils/sendAttachmentsToWorkspace";
import {
	type HostAttachmentRead,
	useAttachmentSource,
} from "../../../../../../hooks/useAttachmentSource";
import { useChatImageGallery } from "../../../../../../providers/ChatImageGalleryProvider";
import { PreviewableImage } from "../../../../../AttachmentImage/components/PreviewableImage";

export function AttachmentThumbnail({
	galleryId,
	hostRead,
	part,
}: {
	galleryId: string;
	hostRead: HostAttachmentRead | null;
	part: AttachmentPart;
}) {
	const { open, registerThumbnail } = useChatImageGallery();
	const { src, isLoading } = useAttachmentSource(part, hostRead);
	const [unrenderable, setUnrenderable] = useState(false);
	const register = useCallback(
		(element: HTMLElement | null) => {
			registerThumbnail(galleryId, element);
			return () => registerThumbnail(galleryId, null);
		},
		[galleryId, registerThumbnail],
	);
	if (isLoading)
		return (
			<div className="size-40 animate-pulse rounded-2xl bg-foreground/10" />
		);
	if (!src || unrenderable)
		return (
			<AttachmentFileCard
				className="w-auto min-w-40 max-w-72"
				mediaType={part.mimeType}
				name={part.name}
			/>
		);
	return (
		<PreviewableImage
			filename={part.name}
			onClick={() => open(galleryId)}
			onError={() => setUnrenderable(true)}
			ref={register}
			src={src}
		/>
	);
}
