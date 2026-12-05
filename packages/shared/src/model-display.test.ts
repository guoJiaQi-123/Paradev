import { describe, expect, it } from "bun:test";
import {
	displayConfigOptions,
	displayModels,
	parseModelDisplayPrefs,
} from "./model-display";

const models = [
	{ id: "opus", label: "Opus" },
	{ id: "sonnet", label: "Sonnet" },
	{ id: "haiku", label: "Haiku" },
];
const prefs = {
	agents: {
		claude: { hidden: ["haiku", "sonnet"], aliases: { opus: "大杯" } },
	},
};

describe("model display", () => {
	it("hides and renames per agent, leaving other agents alone", () => {
		expect(displayModels(prefs, "claude", models)).toEqual([
			{ id: "opus", label: "大杯" },
		]);
		expect(displayModels(prefs, "codex", models)).toEqual(models);
		expect(displayModels(null, "claude", models)).toEqual(models);
	});

	it("keeps the model in use even when hidden", () => {
		expect(
			displayModels(prefs, "claude", models, "sonnet").map((m) => m.id),
		).toEqual(["opus", "sonnet"]);
	});

	it("touches only a session's model setting", () => {
		const effort = {
			id: "effort",
			label: "Effort",
			category: "thought_level",
			options: [{ id: "haiku", label: "Haiku" }],
		};
		const model = {
			id: "model",
			label: "Model",
			category: "model",
			currentValue: "opus",
			options: models,
		};
		const [shownModel, shownEffort] = displayConfigOptions(prefs, "claude", [
			model,
			effort,
		]);
		expect(shownModel?.options).toEqual([{ id: "opus", label: "大杯" }]);
		expect(shownEffort).toBe(effort);
	});

	it("parses only the expected shape", () => {
		expect(
			parseModelDisplayPrefs({
				agents: {
					claude: {
						hidden: ["a", "a", 3],
						aliases: { a: "  A  ", b: "", c: 1 },
					},
					junk: "x",
				},
			}),
		).toEqual({ agents: { claude: { hidden: ["a"], aliases: { a: "A" } } } });
		expect(parseModelDisplayPrefs("nope")).toEqual({ agents: {} });
	});
});
