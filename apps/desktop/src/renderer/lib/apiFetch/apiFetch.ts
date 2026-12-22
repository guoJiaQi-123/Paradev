import { env } from "renderer/env.renderer";
import { getAuthToken } from "renderer/lib/auth-client";

/** `fetch` for an API path outside tRPC, sent as the signed-in user. */
export function apiFetch(path: string, init?: RequestInit): Promise<Response> {
	const headers = new Headers(init?.headers);
	const token = getAuthToken();
	if (token) headers.set("Authorization", `Bearer ${token}`);
	return fetch(`${env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "")}${path}`, {
		...init,
		headers,
	});
}
