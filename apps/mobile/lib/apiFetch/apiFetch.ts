import { sessionFetch, sessionHeaders } from "@/lib/auth/sessionTransport";
import { env } from "@/lib/env";

/** `fetch` for an API path outside tRPC, sent as the signed-in user. */
export function apiFetch(
	path: string,
	init: {
		method?: string;
		headers?: Record<string, string>;
		body?: string;
	} = {},
): Promise<Response> {
	return sessionFetch(`${env.EXPO_PUBLIC_API_URL.replace(/\/$/, "")}${path}`, {
		...init,
		headers: { ...sessionHeaders(), ...init.headers },
	});
}
