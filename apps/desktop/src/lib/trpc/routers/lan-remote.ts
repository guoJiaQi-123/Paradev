import { getLanRemoteServer } from "main/lib/lan-remote/lan-remote-server";
import { z } from "zod";
import { publicProcedure, router } from "..";

export const createLanRemoteRouter = () => {
	return router({
		getStatus: publicProcedure.query(() => getLanRemoteServer().getStatus()),
		start: publicProcedure
			.input(
				z
					.object({
						port: z.number().int().min(1024).max(65535).optional(),
					})
					.optional(),
			)
			.mutation(({ input }) => getLanRemoteServer().start(input?.port)),
		stop: publicProcedure.mutation(() => getLanRemoteServer().stop()),
		rotateToken: publicProcedure.mutation(() =>
			getLanRemoteServer().rotateToken(),
		),
	});
};
