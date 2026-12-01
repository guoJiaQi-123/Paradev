export interface CustomServerEndpoints {
	/** Raw base input saved by the user, e.g. `10.254.166.9` or `http://10.254.166.9:43880`. */
	raw: string;
	apiUrl: string;
	relayUrl: string;
	realtimeUrl: string;
	webUrl: string;
	/** Optional LAN pairing token if user pasted a `/lan-pair?token=...` URL. */
	pairToken?: string;
}

/**
 * Parses either:
 *  - a bare IP/host (`10.254.166.9`, `192.168.1.6`) -> direct dev ports `:3001`, `:3013`, `:3018`, `:3000`
 *  - a gateway URL (`http://10.254.166.9:43880` or `http://10.254.166.9:43880/lan-pair?token=...`)
 *    -> same-origin gateway paths (`<origin>`, `<origin>/relay`, `<origin>/realtime`)
 *  - an explicit API port URL (`http://10.254.166.9:3001`) -> sibling dev ports `:3001`, `:3013`, `:3018`, `:3000`
 */
export function parseServerInput(input: string): CustomServerEndpoints | null {
	const trimmed = input.trim();
	if (!trimmed) return null;

	const withScheme = /^https?:\/\//i.test(trimmed)
		? trimmed
		: `http://${trimmed}`;

	let parsed: URL;
	try {
		parsed = new URL(withScheme);
	} catch {
		return null;
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
	if (!parsed.hostname) return null;

	const pairToken = parsed.searchParams.get("token")?.trim() || undefined;
	const proto = parsed.protocol;
	const host = parsed.hostname;
	const explicitPort = parsed.port;

	if (!explicitPort || explicitPort === "3001") {
		return {
			raw: trimmed,
			apiUrl: `${proto}//${host}:3001`,
			relayUrl: `${proto}//${host}:3013`,
			realtimeUrl: `${proto}//${host}:3018`,
			webUrl: `${proto}//${host}:3000`,
			pairToken,
		};
	}

	const origin = parsed.origin;
	return {
		raw: trimmed,
		apiUrl: origin,
		relayUrl: `${origin}/relay`,
		realtimeUrl: `${origin}/realtime`,
		webUrl: origin,
		pairToken,
	};
}
