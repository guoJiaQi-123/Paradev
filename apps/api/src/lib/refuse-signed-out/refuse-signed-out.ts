import { timingSafeEqual } from "node:crypto";
import { getRequestSession } from "@superset/auth/server";
import { NextResponse } from "next/server";
import { env } from "@/env";
import { sessionFromOAuthBearer } from "@/trpc/context";

/** The 401 a private server answers a caller with no session, or null to go on. */
export async function refuseSignedOut(
	req: Request,
): Promise<NextResponse | null> {
	if (env.PRIVATE_SERVER !== "1") return null;
	const session =
		(await getRequestSession(req.headers)) ??
		(await sessionFromOAuthBearer(req.headers));
	return session
		? null
		: NextResponse.json({ error: "Not signed in" }, { status: 401 });
}

/** The widget has no session of its own; it carries WIDGET_TOKEN from its build. */
export async function refuseUnknownWidget(
	req: Request,
): Promise<NextResponse | null> {
	const sent = Buffer.from(
		req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "",
	);
	const expected = Buffer.from(env.WIDGET_TOKEN ?? "");
	if (
		expected.length > 0 &&
		sent.length === expected.length &&
		timingSafeEqual(sent, expected)
	) {
		return null;
	}
	return refuseSignedOut(req);
}
