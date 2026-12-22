import { string, table } from "@superset/cli-framework";
import { sessionsReports } from "@superset/tools/operations/sessions/reports";
import { command } from "../../../lib/command";
import { sessionWorkspaceOptions } from "../../../lib/sessions";
import { createCliToolContext, runOperation } from "../../../lib/tool-context";

export default command({
	description: "List the chats working for a chat, and what they reported",
	options: {
		...sessionWorkspaceOptions,
		session: string()
			.required()
			.desc(
				"Chat they report to: a chat session ID, or $SUPERSET_TERMINAL_ID from inside it",
			),
	},
	display: (data) =>
		table(
			(data ?? []) as unknown as Record<string, unknown>[],
			["state", "title", "workspaceId", "childSessionId"],
			["STATE", "TASK", "WORKSPACE", "SESSION"],
		),
	run: async ({ ctx, options }) => {
		const tools = createCliToolContext(ctx, {
			host: options.host ?? undefined,
			local: options.local ?? undefined,
		});
		return runOperation(
			sessionsReports,
			{ workspaceId: options.workspace, sessionId: options.session },
			tools,
		);
	},
});
