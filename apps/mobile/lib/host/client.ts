import { getFreshJwt } from "@/lib/auth/client";
import { env } from "@/lib/env";
import { apiClient } from "@/lib/trpc/client";

// Mobile relay access: this file only supplies the relay URL and a
// fresh-enough JWT from the auth client. Typed host tRPC clients live in
// lib/host-service/client.

// The API decides which relay this user's host is on. Primed once after
// sign-in and cached; the Expo env is the fallback until then and if the API
// is unreachable. Sync getter so the URL builders that depend on it stay sync.
let relayOverride: string | null = null;

function isLoopbackUrl(raw: string): boolean {
	try {
		const h = new URL(raw).hostname.toLowerCase();
		return (
			h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]"
		);
	} catch {
		return false;
	}
}

export async function primeRelayUrl(): Promise<void> {
	// In LAN same-origin web mode, relay traffic is proxied at `<origin>/relay`;
	// never let the API override it with `http://localhost:3013`, which a phone cannot reach.
	if (
		process.env.EXPO_PUBLIC_LAN_SAME_ORIGIN === "1" &&
		typeof window !== "undefined" &&
		window.location?.origin
	) {
		relayOverride = `${window.location.origin}/relay`;
		return;
	}
	try {
		const endpoint = await apiClient.host.relayEndpoint.query();
		if (endpoint?.url) {
			const candidate = endpoint.url.replace(/\/$/, "");
			// When a physical device is configured with a non-loopback LAN relay URL,
			// never overwrite it with a `localhost`/`127.0.0.1` URL from the dev API.
			if (
				isLoopbackUrl(candidate) &&
				env.EXPO_PUBLIC_RELAY_URL &&
				!isLoopbackUrl(env.EXPO_PUBLIC_RELAY_URL)
			) {
				return;
			}
			relayOverride = candidate;
		}
	} catch {
		// Keep the env fallback.
	}
}

export function getRelayUrl(): string {
	const url = relayOverride ?? env.EXPO_PUBLIC_RELAY_URL;
	if (!url) {
		throw new Error(
			"EXPO_PUBLIC_RELAY_URL is not set — live sessions need the relay. " +
				"Add it to your environment and restart `expo start`.",
		);
	}
	return url.replace(/\/$/, "");
}

export async function getHostAuthToken(options?: {
	forceRefresh?: boolean;
	signal?: AbortSignal;
}): Promise<string> {
	const token = getFreshJwt({ forceRefresh: options?.forceRefresh });
	const signal = options?.signal;
	if (!signal) return token;
	// The mint is shared between callers, so an abort ends this caller's wait only.
	return new Promise<string>((resolve, reject) => {
		const onAbort = () => reject(signal.reason ?? new Error("Aborted"));
		token
			.then(resolve, reject)
			.finally(() => signal.removeEventListener("abort", onAbort));
		if (signal.aborted) onAbort();
		else signal.addEventListener("abort", onAbort);
	});
}
