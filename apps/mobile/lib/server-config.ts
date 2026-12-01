import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import {
	type CustomServerEndpoints,
	parseServerInput,
} from "./parse-server-input";

export { type CustomServerEndpoints, parseServerInput };

const STORAGE_KEY = "paradev_custom_server_base";

function readRawStored(): string | null {
	try {
		if (Platform.OS === "web") {
			return typeof window !== "undefined"
				? window.localStorage.getItem(STORAGE_KEY)
				: null;
		}
		return SecureStore.getItem(STORAGE_KEY);
	} catch {
		return null;
	}
}

function writeRawStored(value: string | null): void {
	try {
		if (Platform.OS === "web") {
			if (typeof window === "undefined") return;
			if (value === null) window.localStorage.removeItem(STORAGE_KEY);
			else window.localStorage.setItem(STORAGE_KEY, value);
			return;
		}
		if (value === null) {
			void SecureStore.deleteItemAsync(STORAGE_KEY);
		} else {
			SecureStore.setItem(STORAGE_KEY, value);
		}
	} catch {
		// Best-effort persistence
	}
}

export function getSavedServerEndpoints(): CustomServerEndpoints | null {
	const raw = readRawStored();
	return raw ? parseServerInput(raw) : null;
}

export function saveServerInput(input: string): CustomServerEndpoints | null {
	const parsed = parseServerInput(input);
	if (!parsed) return null;
	writeRawStored(parsed.raw);
	return parsed;
}

export function clearSavedServer(): void {
	writeRawStored(null);
}
