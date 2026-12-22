import { z } from "zod";
import { defineOperation } from "../../operation";
import { callSessions, workspaceSessionInput } from "./host-sessions";

export const sessionsReports = defineOperation({
	name: "sessions_reports",
	cli: ["sessions", "reports"],
	title: "List worker reports",
	description:
		"List the chats that were started or prompted with `reportTo` naming this chat: what each was asked, its state (`working`, `done`, `failed`, `stopped`), its final message, and when that was delivered. The host keeps this list, so it is right after a restart or a compacted context.",
	annotations: {
		readOnlyHint: true,
		destructiveHint: false,
		openWorldHint: true,
	},
	input: z.object({
		...workspaceSessionInput,
		sessionId: z
			.string()
			.min(1)
			.describe(
				"The chat the workers report to: its chat session ID, or from inside it the value of $SUPERSET_TERMINAL_ID.",
			),
	}),
	async run(input, ctx) {
		const host = await ctx.workspaceHost(input.workspaceId, input.hostId);
		return callSessions(() =>
			host.sessions.reports.query({ sessionId: input.sessionId }),
		);
	},
	summary(output) {
		const working = output.filter((report) => report.state === "working");
		return `${output.length} worker(s), ${working.length} still working`;
	},
});
