import { describe, expect, test } from "bun:test";
import { MAX_BATTLE_MODELS, toggleBattleChoice } from "./BattlePicker";

describe("battle picker", () => {
	test("toggles keep pick order, and a default model is its own choice", () => {
		const opus = { agentId: "claude", modelId: "opus" };
		const codex = { agentId: "codex", modelId: null };
		let value = toggleBattleChoice([], opus);
		value = toggleBattleChoice(value, codex);
		value = toggleBattleChoice(value, { agentId: "claude", modelId: null });
		expect(value).toEqual([opus, codex, { agentId: "claude", modelId: null }]);
		expect(toggleBattleChoice(value, opus)).toEqual(value.slice(1));
	});

	test("stops adding at the cap but still removes", () => {
		const full = Array.from({ length: MAX_BATTLE_MODELS }, (_, i) => ({
			agentId: "a",
			modelId: `m${i}`,
		}));
		expect(toggleBattleChoice(full, { agentId: "b", modelId: null })).toEqual(
			full,
		);
		expect(
			toggleBattleChoice(full, { agentId: "a", modelId: "m0" }),
		).toHaveLength(MAX_BATTLE_MODELS - 1);
	});
});
