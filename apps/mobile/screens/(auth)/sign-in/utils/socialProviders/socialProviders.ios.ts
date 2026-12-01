import type { SocialProvider } from "../../components/SocialButton";

export const SOCIAL_PROVIDERS: readonly SocialProvider[] =
	process.env.EXPO_PUBLIC_NO_APPLE_AUTH === "1"
		? ["github", "google"]
		: ["apple", "github", "google"];
