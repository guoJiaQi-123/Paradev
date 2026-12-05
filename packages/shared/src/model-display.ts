/**
 * Which models the pickers show, and what they call them — per agent preset
 * ("claude", "codex", "pi"…), set once in settings and read by desktop and
 * mobile alike. A model nobody has hidden shows, so a new release turns up
 * without anyone opting it in.
 */
export interface ModelDisplayAgent {
	hidden?: string[];
	aliases?: Record<string, string>;
}

export interface ModelDisplayPrefs {
	agents: Record<string, ModelDisplayAgent>;
}

export const EMPTY_MODEL_DISPLAY: ModelDisplayPrefs = { agents: {} };

const MAX_ALIAS = 60;

/** The prefs a client sent, kept to their shape and sizes; anything else drops. */
export function parseModelDisplayPrefs(raw: unknown): ModelDisplayPrefs {
	const agents: Record<string, ModelDisplayAgent> = {};
	const source =
		raw && typeof raw === "object" && "agents" in raw
			? (raw as { agents: unknown }).agents
			: null;
	if (!source || typeof source !== "object") return { agents };
	for (const [presetId, value] of Object.entries(source).slice(0, 50)) {
		if (!value || typeof value !== "object") continue;
		const { hidden, aliases } = value as Record<string, unknown>;
		const entry: ModelDisplayAgent = {};
		if (Array.isArray(hidden)) {
			entry.hidden = [
				...new Set(hidden.filter((id): id is string => typeof id === "string")),
			].slice(0, 500);
		}
		if (aliases && typeof aliases === "object") {
			entry.aliases = Object.fromEntries(
				Object.entries(aliases)
					.filter(
						(pair): pair is [string, string] =>
							typeof pair[1] === "string" && pair[1].trim().length > 0,
					)
					.slice(0, 500)
					.map(([id, alias]) => [id, alias.trim().slice(0, MAX_ALIAS)]),
			);
		}
		agents[presetId] = entry;
	}
	return { agents };
}

/**
 * A picker's models as the settings want them: hidden ones out, aliases on.
 * `keepId` — the model in use — stays even when hidden, so a picker never
 * loses its own selection.
 */
export function displayModels<T extends { id: string; label: string }>(
	prefs: ModelDisplayPrefs | null | undefined,
	presetId: string | null | undefined,
	models: readonly T[],
	keepId?: string | null,
): T[] {
	const agent = presetId ? prefs?.agents[presetId] : undefined;
	if (!agent) return [...models];
	const hidden = new Set(agent.hidden ?? []);
	return models
		.filter((model) => model.id === keepId || !hidden.has(model.id))
		.map((model) => {
			const alias = agent.aliases?.[model.id];
			return alias ? { ...model, label: alias } : model;
		});
}

/** The same, applied to a live session's model setting. */
export function displayConfigOptions<
	O extends {
		category?: string;
		currentValue?: string;
		options: { id: string; label: string }[];
	},
>(
	prefs: ModelDisplayPrefs | null | undefined,
	presetId: string | null | undefined,
	configOptions: readonly O[],
): O[] {
	return configOptions.map((option) =>
		option.category === "model"
			? {
					...option,
					options: displayModels(
						prefs,
						presetId,
						option.options,
						option.currentValue,
					),
				}
			: option,
	);
}
