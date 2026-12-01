// Over plain LAN HTTP (non-secure context on iOS/Android browsers), `crypto.randomUUID`
// is undefined even though `crypto.getRandomValues` works, which breaks expo-crypto's
// web `randomUUID()` and chat command/workspace ID minting. Polyfill before any route
// or library module evaluates.
if (
	typeof globalThis.crypto !== "undefined" &&
	typeof globalThis.crypto.randomUUID !== "function" &&
	typeof globalThis.crypto.getRandomValues === "function"
) {
	(globalThis.crypto as { randomUUID?: () => string }).randomUUID = () => {
		const b = new Uint8Array(16);
		globalThis.crypto.getRandomValues(b);
		b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
		b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
		const h = Array.from(b, (v) => v.toString(16).padStart(2, "0")).join("");
		return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
	};
}
