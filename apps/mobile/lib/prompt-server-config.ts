import { prompt } from "@superset/alert-prompt";
import { Alert, Platform } from "react-native";
import { env } from "./env";
import {
	clearSavedServer,
	getSavedServerEndpoints,
	saveServerInput,
} from "./server-config";

/**
 * Prompts the user for a Mac LAN / CorpLink IP (e.g. `10.254.166.9` or `192.168.1.6`)
 * and saves it to SecureStore/localStorage so the app connects to the new address
 * without rebuilding via Xcode.
 */
export async function promptAndSaveCustomServer(): Promise<boolean> {
	const current = getSavedServerEndpoints();
	const defaultValue = current?.raw ?? env.EXPO_PUBLIC_API_URL;
	const input = await prompt({
		title: "服务器地址",
		message:
			"输入 Mac 的 CorpLink IP（如 10.254.166.9）或局域网 IP（如 192.168.1.6），留空恢复默认：",
		defaultValue,
		placeholder: "10.254.166.9",
		confirmText: "保存",
		selectText: true,
	});
	if (input === null) return false;
	const trimmed = input.trim();
	if (!trimmed) {
		clearSavedServer();
		if (Platform.OS === "web" && typeof window !== "undefined") {
			window.location.reload();
		} else {
			Alert.alert("已恢复默认地址", "请上划关闭并重新打开 App 以生效。");
		}
		return true;
	}
	const saved = saveServerInput(trimmed);
	if (!saved) {
		Alert.alert(
			"地址格式无效",
			"请输入合法的 IP 或 http(s):// 地址，例如 10.254.166.9",
		);
		return false;
	}
	if (Platform.OS === "web" && typeof window !== "undefined") {
		window.location.reload();
	} else {
		Alert.alert(
			"服务器地址已保存",
			`API: ${saved.apiUrl}\nRelay: ${saved.relayUrl}\n\n请上划关闭并重新打开 App 以连接到新地址。`,
		);
	}
	return true;
}
