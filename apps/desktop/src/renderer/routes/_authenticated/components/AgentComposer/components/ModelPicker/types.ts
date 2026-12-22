import type { CatalogModel } from "@superset/shared/agent-models";
export type AgentChoice = {
	presetId: string;
	/** The preset slug the model display settings are keyed by, when `presetId` is an agent config id. */
	displayPresetId?: string;
	iconId?: string;
	label: string;
	models: CatalogModel[];
	loading?: boolean;
	runtimeModels?: boolean;
	onLoad?: () => void;
	catalogKey?: string;
};

/** Other agents the chat can move to; picking one of their models hands the conversation over. */
export type AgentSwitcher = {
	currentPresetId: string;
	agents: AgentChoice[];
	onSwitch: (presetId: string, model: { id: string; label: string }) => void;
};
