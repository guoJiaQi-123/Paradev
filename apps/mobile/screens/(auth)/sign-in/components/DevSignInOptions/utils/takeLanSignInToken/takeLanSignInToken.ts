/** The one-time token the Mac's pairing page put in the URL fragment, taken out of the address bar. */
export function takeLanSignInToken(): string | null {
	if (
		process.env.EXPO_PUBLIC_LAN_SAME_ORIGIN !== "1" ||
		typeof window === "undefined"
	) {
		return null;
	}
	const token = new URLSearchParams(window.location.hash.slice(1)).get(
		"lanSignIn",
	);
	if (token) {
		window.history.replaceState(
			{},
			"",
			window.location.pathname + window.location.search,
		);
	}
	return token;
}
