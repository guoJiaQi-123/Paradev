import { expect, test } from "bun:test";
import { withRestartModels } from "./withRestartModels";

test("only models the live chat lacks are added, and other options are left alone", () => {
	const options = [
		{ id: "mode", label: "Mode", category: "mode", options: [] },
		{
			id: "model",
			label: "Model",
			category: "model",
			options: [{ id: "old", label: "Old" }],
		},
	];
	expect(
		withRestartModels(options, [
			{ id: "old", label: "Old", needsRestart: true },
			{ id: "new", label: "New", needsRestart: true },
			{ id: "other", label: "Other" },
		]),
	).toEqual([
		options[0],
		{
			id: "model",
			label: "Model",
			category: "model",
			options: [
				{ id: "old", label: "Old" },
				{ id: "new", label: "New", needsRestart: true },
			],
		},
	]);
	expect(withRestartModels(options, [{ id: "old", label: "Old" }])).toBe(
		options,
	);
	expect(withRestartModels(options, undefined)).toBe(options);
});
