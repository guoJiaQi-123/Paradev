import { type NextRequest, NextResponse } from "next/server";
import { refuseSignedOut } from "@/lib/refuse-signed-out";
import { readSynced, updateSynced } from "@/lib/synced-json";

export const dynamic = "force-dynamic";

const NAME = "workspace-archive";

type Archive = { archivedAt: Record<string, number> };
const EMPTY: Archive = { archivedAt: {} };

/** Workspaces archived from desktop's sidebar or the phone's home, by id. */
export async function GET(req: NextRequest) {
	const refused = await refuseSignedOut(req);
	if (refused) return refused;
	return NextResponse.json(await readSynced<Archive>(NAME, EMPTY));
}

/** `{ ids, archived }` — a change, not a whole list, so devices never clobber each other. */
export async function POST(req: NextRequest) {
	const refused = await refuseSignedOut(req);
	if (refused) return refused;
	const body = (await req.json().catch(() => null)) as {
		ids?: unknown;
		archived?: unknown;
	} | null;
	const ids = Array.isArray(body?.ids)
		? body.ids
				.filter((id): id is string => typeof id === "string")
				.slice(0, 1000)
		: [];
	if (ids.length === 0 || typeof body?.archived !== "boolean") {
		return NextResponse.json(
			{ error: "Expected { ids: string[], archived: boolean }" },
			{ status: 400 },
		);
	}
	const archived = body.archived;
	return NextResponse.json(
		await updateSynced(NAME, EMPTY, (current) => {
			const archivedAt = { ...current.archivedAt };
			const now = Date.now();
			for (const id of ids) {
				if (archived) archivedAt[id] ??= now;
				else delete archivedAt[id];
			}
			return { archivedAt };
		}),
	);
}
