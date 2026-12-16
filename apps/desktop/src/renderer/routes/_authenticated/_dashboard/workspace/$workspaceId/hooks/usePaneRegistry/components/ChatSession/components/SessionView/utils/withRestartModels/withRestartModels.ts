import type { SessionConfigOption } from "@superset/chat/protocol";
import type { CatalogModel } from "@superset/shared/agent-models";

export function withRestartModels(
	options: SessionConfigOption[],
	catalogModels: readonly CatalogModel[] | undefined,
): SessionConfigOption[] {
	const gained = (catalogModels ?? []).filter((model) => model.needsRestart);
	if (!gained.length) return options;
	let changed = false;
	const merged = options.map((option) => {
		if (option.category !== "model") return option;
		const known = new Set(option.options.map((entry) => entry.id));
		const added = gained.filter((model) => !known.has(model.id));
		if (!added.length) return option;
		changed = true;
		return { ...option, options: [...option.options, ...added] };
	});
	return changed ? merged : options;
}
