import { normalizeWorkspaceTag } from "@superset/shared/workspace-tags";

export const MIN_CONTENDERS = 2;
export const MAX_CONTENDERS = 6;

export interface ContenderChoice {
	agentId: string;
	modelId: string | null;
}

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * The sidebar folder a battle's sessions share: when it ran plus the start of
 * the prompt, so two runs of the same prompt stay apart.
 */
export function battleTag(prompt: string, now: Date): string {
	const firstLine =
		prompt
			.split("\n")
			.map((line) => line.trim())
			.find(Boolean) ?? "";
	const title = firstLine
		// biome-ignore lint/suspicious/noControlCharactersInRegex: tags reject them.
		.replace(/[\u0000-\u001f\u007f]/g, " ")
		.replace(/\s+/g, " ");
	const stamp = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
	const raw = `对战 ${stamp}${title ? ` · ${title}` : ""}`;
	return normalizeWorkspaceTag(raw.slice(0, 64)) ?? `对战 ${stamp}`;
}

/** Index of an earlier contender with the same agent and model, if any. */
export function duplicateOf(
	contenders: readonly ContenderChoice[],
	index: number,
): number | null {
	const self = contenders[index];
	if (!self) return null;
	const earlier = contenders.findIndex(
		(other, i) =>
			i < index &&
			other.agentId === self.agentId &&
			other.modelId === self.modelId,
	);
	return earlier === -1 ? null : earlier;
}

/** Session name, which is also its tab label. */
export function contenderName(
	agentLabel: string,
	modelLabel: string | null,
): string {
	return modelLabel ? `${agentLabel} · ${modelLabel}` : agentLabel;
}
