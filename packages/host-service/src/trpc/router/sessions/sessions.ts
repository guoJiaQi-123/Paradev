import { presetForAcpHarness } from "@superset/chat/core";
import { cursorSchema } from "@superset/chat/protocol";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
	buildChatOverview,
	chatKey,
	chatMarks,
	readFirstPrompts,
} from "../../../chat-marks";
import type { HostServiceContext } from "../../../types";
import { protectedProcedure, queryProcedure, router } from "../../index";
import {
	chatLaunchTarget,
	reactivateWorkspace,
	storedChatConfig,
} from "../agents/agents";
import { seedDefaultsIfEmpty } from "../settings/agent-configs";
import {
	conversationChat,
	createChatSessionInWorkspace,
	createChatSessionSchema,
	requireChatRuntime,
	requireChatSession,
	requireSessionWorkspace,
	restartStoppedChat,
} from "./session-service";
import { sessionsClientId } from "./utils/sessionsClientId";

const sessionInput = z.object({
	workspaceId: z.string().uuid(),
	sessionId: z.string().min(1),
});

/** The chat a worker reports to, named by its ID or its terminal's. */
function reportTarget(ctx: Pick<HostServiceContext, "runtime">, id: string) {
	const reports = ctx.runtime.sessionReports;
	const parentSessionId = reports?.resolveParent(id);
	if (!reports || !parentSessionId)
		throw new TRPCError({
			code: "NOT_FOUND",
			message: `No chat ${id} on this host. Pass a chat session ID, or $SUPERSET_TERMINAL_ID from inside a running chat.`,
		});
	return { reports, parentSessionId };
}

export const sessionsRouter = router({
	closedMidTurn: queryProcedure.query(
		({ ctx }) => ctx.runtime.closedMidTurn?.list() ?? [],
	),
	resumeClosedMidTurn: protectedProcedure.mutation(async ({ ctx }) => ({
		resumed: (await ctx.runtime.closedMidTurn?.resume()) ?? 0,
	})),
	keepClosedMidTurnPaused: protectedProcedure.mutation(({ ctx }) => {
		ctx.runtime.closedMidTurn?.keepPaused();
		return { ok: true };
	}),
	capabilities: protectedProcedure
		.input(z.object({ agent: z.string().min(1) }))
		.query(({ ctx, input }) => {
			seedDefaultsIfEmpty(ctx.db);
			const target = chatLaunchTarget(ctx.db, {
				workspaceId: "",
				agent: input.agent,
				prompt: "",
				surface: "chat",
			});
			return {
				supported:
					!!target && !!ctx.runtime.chat?.()?.live.supports(target.harness),
			};
		}),
	create: protectedProcedure
		.input(createChatSessionSchema)
		.mutation(async ({ ctx, input }) => {
			const report = input.reportTo && reportTarget(ctx, input.reportTo);
			const created = await createChatSessionInWorkspace(ctx, input);
			if (report)
				report.reports.expect({
					parentSessionId: report.parentSessionId,
					childSessionId: created.sessionId,
					workspaceId: input.workspaceId,
					askedSeq: 0,
					prompt: input.prompt,
				});
			reactivateWorkspace(ctx, requireSessionWorkspace(ctx, input.workspaceId));
			return created;
		}),
	list: protectedProcedure
		.input(
			z.object({
				workspaceId: z.string().uuid(),
				limit: z.number().int().positive().max(200).default(50),
			}),
		)
		.query(({ ctx, input }) => {
			requireSessionWorkspace(ctx, input.workspaceId);
			return requireChatRuntime(ctx)
				.commands.listSessions({
					scopeId: input.workspaceId,
					limit: input.limit,
				})
				.filter((session) => presetForAcpHarness(session.harness));
		}),
	/** Every chat of the workspace, closed ones too, with the marks a person set. */
	overview: protectedProcedure
		.input(z.object({ workspaceId: z.string().uuid() }))
		.query(({ ctx, input }) => {
			requireSessionWorkspace(ctx, input.workspaceId);
			const chat = requireChatRuntime(ctx);
			const rows = chat.commands
				.listSessions({ scopeId: input.workspaceId, limit: 200 })
				.filter((session) => presetForAcpHarness(session.harness));
			return buildChatOverview(
				rows,
				readFirstPrompts(
					chat.db,
					rows.map((row) => row.sessionId),
				),
				(key) => chatMarks.get(key),
			);
		}),
	setMarks: protectedProcedure
		.input(
			z.object({
				workspaceId: z.string().uuid(),
				sessionIds: z.array(z.string().min(1)).min(1).max(200),
				archived: z.boolean().optional(),
				pinned: z.boolean().optional(),
			}),
		)
		.mutation(({ ctx, input }) => {
			requireSessionWorkspace(ctx, input.workspaceId);
			const chat = requireChatRuntime(ctx);
			const keys = input.sessionIds.flatMap((sessionId) => {
				const row = chat.sessions.get(sessionId);
				return row?.scopeId === input.workspaceId ? [chatKey(row)] : [];
			});
			if (
				chatMarks.set(keys, {
					archived: input.archived,
					pinned: input.pinned,
				})
			) {
				ctx.eventBus.broadcastChatSessionsChanged({
					workspaceId: input.workspaceId,
					occurredAt: Date.now(),
				});
			}
			return { success: true };
		}),
	get: protectedProcedure.input(sessionInput).query(({ ctx, input }) => {
		const { chat: _chat, ...result } = requireChatSession(
			ctx,
			input.workspaceId,
			input.sessionId,
		);
		return result;
	}),
	read: protectedProcedure
		.input(
			sessionInput.extend({
				limit: z.number().int().positive().max(500).default(200),
				before: cursorSchema.optional(),
			}),
		)
		.query(({ ctx, input }) => {
			const { chat } = requireChatSession(
				ctx,
				input.workspaceId,
				input.sessionId,
			);
			return chat.commands.getItems({
				sessionId: input.sessionId,
				limit: input.limit,
				before: input.before,
			});
		}),
	send: protectedProcedure
		.input(
			sessionInput.extend({
				prompt: z.string().min(1),
				commandId: z.string().uuid().optional(),
				mode: z.enum(["queue", "steer"]).optional(),
				reportTo: z.string().min(1).optional(),
			}),
		)
		.mutation(({ ctx, input }) => {
			const { chat, live } = requireChatSession(
				ctx,
				input.workspaceId,
				input.sessionId,
			);
			if (!live || chat.live.get(input.sessionId)?.state.status === "dead")
				throw new TRPCError({
					code: "CONFLICT",
					message:
						"This chat session is stopped. Resume it before sending a prompt.",
				});
			const report = input.reportTo && reportTarget(ctx, input.reportTo);
			if (report && report.parentSessionId === input.sessionId)
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "A chat cannot report to itself.",
				});
			const askedSeq = chat.journal.cursor(input.sessionId).seq;
			const commandId = input.commandId ?? crypto.randomUUID();
			const turn =
				input.mode === "steer" ? chat.live.get(input.sessionId)?.turn : null;
			const steered = turn?.status === "running";
			const result = chat.commands.prompt({
				commandId,
				sessionId: input.sessionId,
				clientId: sessionsClientId(commandId),
				content: [{ type: "text", text: input.prompt }],
				...(steered ? { steer: { expectedTurnId: turn.id } } : {}),
			});
			if (report)
				report.reports.expect({
					parentSessionId: report.parentSessionId,
					childSessionId: input.sessionId,
					workspaceId: input.workspaceId,
					askedSeq,
					prompt: input.prompt,
				});
			reactivateWorkspace(ctx, requireSessionWorkspace(ctx, input.workspaceId));
			return { ...result, steered };
		}),
	/** The chats that owe this one a report, and those that gave it. */
	reports: protectedProcedure
		.input(z.object({ sessionId: z.string().min(1) }))
		.query(({ ctx, input }) => {
			const { reports, parentSessionId } = reportTarget(ctx, input.sessionId);
			return reports.list(parentSessionId);
		}),
	close: protectedProcedure.input(sessionInput).mutation(({ ctx, input }) => {
		const { chat } = requireChatSession(
			ctx,
			input.workspaceId,
			input.sessionId,
		);
		return chat.commands.closeSession({
			sessionId: input.sessionId,
			userClosed: true,
		});
	}),
	resume: protectedProcedure
		.input(sessionInput.extend({ commandId: z.string().uuid().optional() }))
		.use(async ({ ctx, input, next }) => {
			const result = await next();
			if (result.ok)
				reactivateWorkspace(
					ctx,
					requireSessionWorkspace(ctx, input.workspaceId),
				);
			return result;
		})
		.mutation(async ({ ctx, input }) => {
			const { chat, session: named } = requireChatSession(
				ctx,
				input.workspaceId,
				input.sessionId,
			);
			const presetId = presetForAcpHarness(named.harness);
			if (!presetId)
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "This provider does not support ACP chat.",
				});
			const session = conversationChat(chat, named);
			const running = chat.live.get(session.sessionId);
			if (running && running.state.status !== "dead")
				return {
					kind: "chat" as const,
					sessionId: session.sessionId,
					terminalId: running.terminalId ?? session.sessionId,
					label: presetId,
				};
			if (!session.harnessSessionId)
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: "This chat has no saved provider session to resume.",
				});
			// Reopen on the agent config it ran under, so it keeps that account.
			// A config deleted or moved to another CLI since then falls back to
			// the default account, and the reply says so.
			const { stored, keeps: keepsConfig } = storedChatConfig(ctx.db, session);
			const restarted =
				!session.agentConfigId || keepsConfig
					? await restartStoppedChat(ctx, session)
					: null;
			if (restarted)
				return { kind: "chat" as const, ...restarted, label: presetId };
			const created = await createChatSessionInWorkspace(
				ctx,
				{
					workspaceId: input.workspaceId,
					agent: keepsConfig && stored ? stored.id : presetId,
					resumeSessionId: session.harnessSessionId,
					commandId: input.commandId,
				},
				{ withoutAgentConfig: !keepsConfig },
			);
			if (!session.agentConfigId || keepsConfig) return created;
			return {
				...created,
				notice: stored
					? `Agent "${stored.label}" no longer runs this chat's CLI, so the chat resumed on the default ${presetId} account.`
					: `The agent this chat ran under was deleted, so the chat resumed on the default ${presetId} account.`,
			};
		}),
});
