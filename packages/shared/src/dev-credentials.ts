export const DEV_EMAIL = "admin@local.test";
export const DEV_PASSWORD = "supersetdev";
export const DEV_NAME = "Local Admin";

/** DEV_PASSWORD for an API on this machine; null for any other, where it is not the password. */
export function seededPasswordFor(apiUrl: string): string | null {
	try {
		const host = new URL(apiUrl).hostname;
		return host === "localhost" || host === "127.0.0.1" || host === "[::1]"
			? DEV_PASSWORD
			: null;
	} catch {
		return null;
	}
}
