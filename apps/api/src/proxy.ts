import {
	ORGANIZATION_HEADER,
	TELEMETRY_HEADER,
} from "@superset/shared/constants";
import { parseOriginList } from "@superset/shared/origin-list";
import { withOwnDomainTwins } from "@superset/shared/own-domains";
import { getTrustedVercelPreviewOrigins } from "@superset/shared/vercel-preview-origins";
import { type NextRequest, NextResponse } from "next/server";

import { env } from "./env";

const desktopDevPort = process.env.DESKTOP_VITE_PORT || "5173";
const desktopDevOrigins =
	process.env.NODE_ENV === "development"
		? [
				`http://localhost:${desktopDevPort}`,
				`http://127.0.0.1:${desktopDevPort}`,
			]
		: [];

function getAllowedOrigins(deploymentOrigin: string) {
	return [
		...withOwnDomainTwins([
			env.NEXT_PUBLIC_WEB_URL,
			env.NEXT_PUBLIC_ADMIN_URL,
			env.NEXT_PUBLIC_MARKETING_URL,
			env.NEXT_PUBLIC_DESKTOP_URL,
		]),
		...parseOriginList(env.MOBILE_WEB_ORIGINS),
		...getTrustedVercelPreviewOrigins(deploymentOrigin),
		...desktopDevOrigins,
	];
}

function isDevLanOrigin(origin: string): boolean {
	if (process.env.NODE_ENV !== "development") return false;
	if (origin === "file://" || origin === "null") return true;
	return /^http:\/\/(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+|198\.1[89]\.\d+\.\d+)(:\d+)?$/.test(
		origin,
	);
}

function getCorsHeaders(origin: string | null, deploymentOrigin: string) {
	const allowedOrigins = getAllowedOrigins(deploymentOrigin);
	const isAllowed =
		origin && (allowedOrigins.includes(origin) || isDevLanOrigin(origin));
	return {
		"Access-Control-Allow-Origin": isAllowed ? origin : "",
		"Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
		// The desktop sends ORGANIZATION_HEADER per window; without it in the
		// preflight allow list every scoped request dies before reaching tRPC.
		"Access-Control-Allow-Headers": `Content-Type, Authorization, x-trpc-source, trpc-accept, x-superset-client, ${ORGANIZATION_HEADER}, ${TELEMETRY_HEADER}`,
		"Access-Control-Expose-Headers": "ETag",
		"Access-Control-Allow-Credentials": "true",
	};
}

// The routes a queue or a vendor calls. They skip their signature check in
// development, so a private server, which runs in that mode, closes them.
const UNATTENDED_ROUTES =
	/^\/api\/(automations|chat-moves|chats|cloud-workspaces|environments|github|integrations|jobs|organization-plugins|organizations|pages|support)\//;

export default function proxy(req: NextRequest) {
	if (UNATTENDED_ROUTES.test(req.nextUrl.pathname)) {
		return env.PRIVATE_SERVER === "1"
			? new NextResponse(null, { status: 404 })
			: NextResponse.next();
	}

	const origin = req.headers.get("origin");
	const corsHeaders = getCorsHeaders(origin, req.nextUrl.origin);

	// Handle preflight
	if (req.method === "OPTIONS") {
		return new NextResponse(null, { status: 204, headers: corsHeaders });
	}

	// Add CORS headers to all responses
	const response = NextResponse.next();
	for (const [key, value] of Object.entries(corsHeaders)) {
		response.headers.set(key, value);
	}
	return response;
}

export const config = {
	matcher: [
		"/api/trpc/(.*)",
		"/api/auth/((?!jwks$|oauth2/token$).*)",
		"/api/desktop/version",
		"/api/mobile/version",
		"/api/proxy/linear-image",
		"/api/(automations|chat-moves|chats|cloud-workspaces|environments|github|integrations|jobs|organization-plugins|organizations|pages|support)/(.*)",
	],
};
