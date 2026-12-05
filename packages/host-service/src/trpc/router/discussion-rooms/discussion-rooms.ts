import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { RoomEngine } from "../../../discussion-rooms";
import type { Room } from "../../../discussion-rooms/roomLogic";
import type { HostServiceContext } from "../../../types";
import { protectedProcedure, router } from "../../index";

function engine(ctx: HostServiceContext): RoomEngine {
	const rooms = ctx.runtime.discussionRooms;
	if (!rooms)
		throw new TRPCError({
			code: "NOT_IMPLEMENTED",
			message: "This host doesn't run discussion rooms",
		});
	return rooms;
}

const id = z.string().regex(/^[a-z0-9-]{8,64}$/);
const memberId = z.string().min(1);
const mode = z.enum(["random", "manual"]);
const turnOrder = z.enum(["parallel", "sequential"]);
const newMember = z.object({
	nickname: z.string(),
	agentId: z.string().min(1),
	agentLabel: z.string(),
	harness: z.string().min(1),
	modelId: z.string().nullable(),
	modelLabel: z.string().nullable(),
});

/**
 * Discussion rooms: a few agents discuss a topic in rounds, the user
 * moderates. The discussion runs on this host; clients watch it.
 */
export const discussionRoomsRouter = router({
	/** Long poll: answers when anything changed since `since`, or after ~25s. */
	watch: protectedProcedure
		.input(z.object({ since: z.number(), roomId: id.nullable() }))
		.query(({ ctx, input, signal }) =>
			engine(ctx).watch(input.since, input.roomId, signal),
		),

	create: protectedProcedure
		.input(
			z.object({
				topic: z.string().min(1).max(20_000),
				workspaceId: z.string().min(1),
				hostId: z.string().min(1),
				organizationId: z.string().min(1),
				workspaceLabel: z.string(),
				mode,
				turnOrder,
				roundsTarget: z.number().int().min(1).max(20),
				researchFirst: z.boolean(),
				members: z.array(newMember).min(2).max(6),
				start: z.boolean(),
			}),
		)
		.mutation(({ ctx, input: { start, ...room } }) =>
			engine(ctx).createRoom(room, start),
		),

	/** A room the desktop kept before rooms moved to hosts. */
	import: protectedProcedure
		.input(z.object({ room: z.object({ id }).passthrough() }))
		.mutation(({ ctx, input }) =>
			engine(ctx).importRoom(input.room as unknown as Room),
		),

	update: protectedProcedure
		.input(
			z.object({
				id,
				topic: z.string().max(20_000).optional(),
				mode: mode.optional(),
				turnOrder: turnOrder.optional(),
			}),
		)
		.mutation(({ ctx, input: { id, ...fields } }) =>
			engine(ctx).updateRoom(id, fields),
		),

	delete: protectedProcedure
		.input(z.object({ id }))
		.mutation(({ ctx, input }) => engine(ctx).deleteRoom(input.id)),

	addMember: protectedProcedure
		.input(z.object({ id, member: newMember }))
		.mutation(({ ctx, input }) =>
			engine(ctx).addMember(input.id, input.member),
		),

	renameMember: protectedProcedure
		.input(z.object({ id, memberId, nickname: z.string() }))
		.mutation(({ ctx, input }) =>
			engine(ctx).renameMember(input.id, input.memberId, input.nickname),
		),

	removeMember: protectedProcedure
		.input(z.object({ id, memberId }))
		.mutation(({ ctx, input }) =>
			engine(ctx).removeMember(input.id, input.memberId),
		),

	startRounds: protectedProcedure
		.input(z.object({ id, rounds: z.number().int().min(1).max(20).optional() }))
		.mutation(({ ctx, input }) =>
			engine(ctx).startRounds(input.id, input.rounds),
		),

	retrySpeaker: protectedProcedure
		.input(z.object({ id, memberId }))
		.mutation(({ ctx, input }) =>
			engine(ctx).retrySpeaker(input.id, input.memberId),
		),

	speakNow: protectedProcedure
		.input(z.object({ id, memberId }))
		.mutation(({ ctx, input }) =>
			engine(ctx).speakNow(input.id, input.memberId),
		),

	postMessage: protectedProcedure
		.input(z.object({ id, text: z.string().min(1).max(20_000) }))
		.mutation(({ ctx, input }) =>
			engine(ctx).postMessage(input.id, input.text),
		),

	stop: protectedProcedure
		.input(z.object({ id }))
		.mutation(({ ctx, input }) => engine(ctx).stopRoom(input.id)),

	summarize: protectedProcedure
		.input(z.object({ id, memberId }))
		.mutation(({ ctx, input }) =>
			engine(ctx).summarize(input.id, input.memberId),
		),
});
