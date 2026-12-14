import { create } from "zustand";

/**
 * A request, made from the command palette, to open a chat's find bar on a
 * query and land on its match in one message. The chat's transcript consumes
 * it once it is the active pane.
 */
interface ChatFindIntent {
	sessionId: string;
	query: string;
	itemId?: string;
}

interface ChatFindIntentState {
	intent: ChatFindIntent | null;
	request: (intent: ChatFindIntent) => void;
	consume: (sessionId: string) => ChatFindIntent | null;
}

export const useChatFindIntent = create<ChatFindIntentState>((set, get) => ({
	intent: null,
	request: (intent) => set({ intent }),
	consume: (sessionId) => {
		const { intent } = get();
		if (!intent || intent.sessionId !== sessionId) return null;
		set({ intent: null });
		return intent;
	},
}));
