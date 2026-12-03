import { transcriptItemKey, userMessageText } from "@superset/chat/core";
import type {
	AgentMessage,
	Item,
	ToolCall,
	UserContent,
	UserMessage,
} from "@superset/chat/protocol";
import { isImageAttachment } from "@superset/chat/protocol";
import type { AttachmentPart } from "../../../../../../utils/sendAttachmentsToWorkspace";
import {
	attachmentDisplayName,
	parseAttachmentTags,
} from "../../../../utils/attachmentTags";
import type { TranscriptRow } from "../transcriptRows";

export type GalleryImage =
	| {
			kind?: "path";
			id: string;
			/** Relative to the worktree, as the item names it. */
			path: string;
			mimeType: string;
			filename: string;
			alt?: string | undefined;
	  }
	| {
			kind: "part";
			id: string;
			part: AttachmentPart;
			mimeType: string;
			filename: string;
			alt?: string | undefined;
	  };

type ItemImage =
	| {
			kind: "path";
			path: string;
			mimeType: string;
			alt?: string | undefined;
			name?: string | undefined;
	  }
	| {
			kind: "part";
			key: string;
			part: AttachmentPart;
			mimeType: string;
			name: string;
	  };

/** `owner` is the transcript key of the item that shows the image. */
export function galleryImageId(owner: string, path: string): string {
	return JSON.stringify([owner, path]);
}

export function attachmentPartKey(part: AttachmentPart, index: number): string {
	return part.fileId ?? part.attachmentId ?? `${part.name}-${index}`;
}

export function galleryPartImageId(
	owner: string,
	part: AttachmentPart,
	index: number,
): string {
	return JSON.stringify([owner, "part", attachmentPartKey(part, index)]);
}

function userImages(content: readonly UserContent[]): ItemImage[] {
	const fromTags: ItemImage[] = parseAttachmentTags(
		userMessageText({ content }),
	)
		.attachments.filter((attachment) => attachment.type.startsWith("image/"))
		.map((attachment) => ({
			kind: "path",
			path: attachment.path,
			mimeType: attachment.type,
			name: attachmentDisplayName(attachment),
		}));

	const parts = content.flatMap((part) =>
		part.type === "attachment" ? [part] : [],
	);
	const fromParts: ItemImage[] = [];
	for (let index = 0; index < parts.length; index++) {
		const part = parts[index];
		if (!part || !part.mimeType.startsWith("image/")) continue;
		fromParts.push({
			kind: "part",
			key: `part:${attachmentPartKey(part, index)}`,
			part,
			mimeType: part.mimeType,
			name: part.name,
		});
	}

	return [...fromTags, ...fromParts];
}

function itemImages(item: Item): ItemImage[] {
	switch (item.kind) {
		case "user_message":
			return userImages((item as UserMessage).content);
		case "agent_message":
		case "tool_call":
			return ((item as AgentMessage | ToolCall).attachments ?? [])
				.filter(isImageAttachment)
				.map((image) => ({
					kind: "path" as const,
					path: image.path,
					mimeType: image.mimeType,
					alt: image.alt,
				}));
		default:
			return [];
	}
}

function rowItems(row: TranscriptRow): Item[] {
	switch (row.kind) {
		case "item":
			return [row.item];
		case "tool_run":
			return row.items;
		case "outbox":
			return [
				{
					id: row.entry.clientId,
					kind: "user_message",
					clientId: row.entry.clientId,
					startedAtMs: 0,
					content: row.entry.content,
				} satisfies UserMessage,
			];
		default:
			return [];
	}
}

/**
 * Every image the transcript shows, in reading order. A row shows each path
 * once, so a run that reads the same file twice contributes one entry, owned
 * by the first call that carried it.
 */
export function galleryImages(rows: readonly TranscriptRow[]): GalleryImage[] {
	const images: GalleryImage[] = [];
	for (const row of rows) {
		const seen = new Set<string>();
		for (const item of rowItems(row)) {
			const owner = transcriptItemKey(item);
			for (const image of itemImages(item)) {
				if (image.kind === "part") {
					if (seen.has(image.key)) continue;
					seen.add(image.key);
					const partKey = image.key.slice("part:".length);
					images.push({
						kind: "part",
						id: JSON.stringify([owner, "part", partKey]),
						part: image.part,
						mimeType: image.mimeType,
						filename: image.name,
					});
					continue;
				}
				if (seen.has(image.path)) continue;
				seen.add(image.path);
				images.push({
					id: galleryImageId(owner, image.path),
					path: image.path,
					mimeType: image.mimeType,
					filename: image.name ?? image.path.split("/").pop() ?? image.path,
					alt: image.alt,
				});
			}
		}
	}
	return images;
}
