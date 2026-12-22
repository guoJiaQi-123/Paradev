const fs = require("node:fs");
const path = require("node:path");

/**
 * The home-screen widget: sessions waiting on you or running, and today's
 * plan. It asks the devbox API itself — a personal signing team has no App
 * Group to share the app's data through — so prebuild bakes in where that
 * API is (EXPO_PUBLIC_API_URL, the same one the app uses) and WIDGET_TOKEN,
 * which that API accepts for this one summary.
 *
 * @type {import('@bacons/apple-targets/app.plugin').ConfigFunction}
 */
module.exports = () => {
	const apiUrl = (process.env.EXPO_PUBLIC_API_URL || "").replace(/\/$/, "");
	fs.writeFileSync(
		path.join(__dirname, "ApiUrl.generated.swift"),
		[
			"// Written by expo-target.config.js at prebuild; not checked in.",
			`let paradevApiUrl = ${JSON.stringify(apiUrl)}`,
			`let paradevWidgetToken = ${JSON.stringify(process.env.WIDGET_TOKEN || "")}`,
			"",
		].join("\n"),
	);
	return {
		type: "widget",
		name: "ParadevWidget",
		displayName: "Paradev",
		deploymentTarget: "17.0",
		frameworks: ["SwiftUI", "WidgetKit"],
	};
};
