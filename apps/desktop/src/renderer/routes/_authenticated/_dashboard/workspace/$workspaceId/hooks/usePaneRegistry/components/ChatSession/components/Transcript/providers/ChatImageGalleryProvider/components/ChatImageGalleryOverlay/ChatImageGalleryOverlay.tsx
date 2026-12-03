import { Trans } from "@lingui/react/macro";
import { workspaceTrpc } from "@superset/workspace-client";
import { useCallback } from "react";
import { ImagePreviewOverlay } from "renderer/routes/_authenticated/components/ImagePreviewOverlay";
import { useCopyImageToClipboard } from "renderer/routes/_authenticated/hooks/useCopyImageToClipboard";
import { useSaveImageToDownloads } from "renderer/routes/_authenticated/hooks/useSaveImageToDownloads";
import { useChatPaneActions } from "../../../../../../providers/ChatPaneActionsProvider";
import {
	type HostAttachmentRead,
	useAttachmentSource,
} from "../../../../hooks/useAttachmentSource";
import {
	type ChatImageSource,
	useChatImageSource,
} from "../../../../hooks/useChatImageSource";
import type { GalleryImage } from "../../../../utils/galleryImages";
import { PrefetchChatImage } from "./components/PrefetchChatImage";

type OverlayProps = {
	image: GalleryImage;
	previous: GalleryImage | undefined;
	next: GalleryImage | undefined;
	open: boolean;
	position: { index: number; total: number };
	onClose: () => void;
	onPrevious: () => void;
	onNext: () => void;
	focusOnClose: () => HTMLElement | null | undefined;
};

function GalleryOverlayView({
	focusOnClose,
	image,
	next,
	onClose,
	onNext,
	onPrevious,
	open,
	position,
	previous,
	source,
}: OverlayProps & { source: ChatImageSource }) {
	const saveImageToDownloads = useSaveImageToDownloads();
	const copyImage = useCopyImageToClipboard();
	const src = source.status === "ready" ? source.src : null;
	const filename = image.filename;
	return (
		<>
			<ImagePreviewOverlay
				fallback={
					source.status === "error" ? (
						<Trans>Couldn't load {filename}</Trans>
					) : undefined
				}
				filename={filename}
				focusOnClose={focusOnClose}
				onClose={onClose}
				onCopy={src ? () => copyImage(src) : undefined}
				onDownload={() =>
					src ? saveImageToDownloads(src, filename) : Promise.resolve()
				}
				onNext={onNext}
				onPrevious={onPrevious}
				open={open}
				position={position}
				src={src}
			/>
			{open && previous && (
				<PrefetchChatImage image={previous} key={previous.id} />
			)}
			{open && next && <PrefetchChatImage image={next} key={next.id} />}
		</>
	);
}

function PathImageOverlay(
	props: OverlayProps & { image: Extract<GalleryImage, { kind?: "path" }> },
) {
	const source = useChatImageSource(props.image, { full: true });
	return <GalleryOverlayView {...props} source={source} />;
}

function PartImageOverlay(
	props: OverlayProps & { image: Extract<GalleryImage, { kind: "part" }> },
) {
	const { workspaceId } = useChatPaneActions();
	const host = workspaceTrpc.useUtils().client;
	const hostRead = useCallback<HostAttachmentRead>(
		(attachmentId) => host.attachments.read.query({ attachmentId }),
		[host],
	);
	const { src, isLoading } = useAttachmentSource(
		props.image.part,
		workspaceId ? hostRead : null,
		{ full: true },
	);
	const source: ChatImageSource = isLoading
		? { status: "loading" }
		: src
			? { status: "ready", src }
			: { status: "error" };
	return <GalleryOverlayView {...props} source={source} />;
}

export function ChatImageGalleryOverlay(props: OverlayProps) {
	if (props.image.kind === "part") {
		return <PartImageOverlay {...props} image={props.image} />;
	}
	return <PathImageOverlay {...props} image={props.image} />;
}
