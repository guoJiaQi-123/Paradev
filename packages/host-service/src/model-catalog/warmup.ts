import { acpHarnessForPreset } from "../chat-v3/acpCatalogue";
import type { HostDb } from "../db";
import { hostAgentConfigs } from "../db/schema";
import { chatLaunchPresetId } from "../terminal-agents/agent-config";
import { discoverAgentModels } from "./catalog";

const WARMUP_DELAY_MS = 5_000;

/** Asks each chat agent for its models once, so the first picker need not wait. */
export function startModelCatalogWarmup(db: HostDb): void {
	setTimeout(async () => {
		for (const config of db.select().from(hostAgentConfigs).all()) {
			if (!acpHarnessForPreset(chatLaunchPresetId(config))) continue;
			await discoverAgentModels(db, { agent: config.id, surface: "chat" });
		}
	}, WARMUP_DELAY_MS).unref();
}
