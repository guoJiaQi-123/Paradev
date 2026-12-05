import {
	EMPTY_MODEL_DISPLAY,
	type ModelDisplayPrefs,
	parseModelDisplayPrefs,
} from "@superset/shared/model-display";
import { type NextRequest, NextResponse } from "next/server";
import { readSynced, updateSynced } from "@/lib/synced-json";

export const dynamic = "force-dynamic";

const NAME = "model-display";

/** Which models the pickers show and what they call them (settings → 模型). */
export async function GET() {
	return NextResponse.json(
		parseModelDisplayPrefs(
			await readSynced<ModelDisplayPrefs>(NAME, EMPTY_MODEL_DISPLAY),
		),
	);
}

export async function PUT(req: NextRequest) {
	const prefs = parseModelDisplayPrefs(await req.json().catch(() => null));
	return NextResponse.json(await updateSynced(NAME, prefs, () => prefs));
}
