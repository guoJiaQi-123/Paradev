export interface SeenBinding {
	terminalId: string;
	lastEventAt: number;
	chatSessionId?: string;
	/** Absent on a host that does not keep seen marks. */
	seenAt?: number | null;
}

export interface SeenChat {
	sessionId: string;
	status: string;
	updatedAt: number;
}

export interface SeenMark {
	terminalId: string;
	at: number;
}

/** Another device saw the chat's agent through its last event. */
export function hostSawChat(binding: SeenBinding | undefined): boolean {
	return binding?.seenAt != null && binding.seenAt >= binding.lastEventAt;
}

/**
 * Seen marks this phone has that its host lacks. Chats are keyed here by
 * session and timed by the chat row, so a read chat goes to the host as its
 * binding's terminal, seen through the binding's last event.
 */
export function planSeenPush({
	bindings,
	chats,
	local,
	sent,
}: {
	bindings: readonly SeenBinding[];
	chats: readonly SeenChat[];
	local: Readonly<Record<string, number>>;
	sent: ReadonlyMap<string, number>;
}): SeenMark[] {
	const marks: SeenMark[] = [];
	const chatBindings = new Map<string, SeenBinding>();
	for (const binding of bindings) {
		if (binding.seenAt === undefined) continue;
		if (binding.chatSessionId) {
			chatBindings.set(binding.chatSessionId, binding);
			continue;
		}
		const mine = local[binding.terminalId] ?? 0;
		if (mine > (binding.seenAt ?? 0))
			marks.push({ terminalId: binding.terminalId, at: mine });
	}
	for (const chat of chats) {
		const binding = chatBindings.get(chat.sessionId);
		if (!binding || chat.status !== "idle" || hostSawChat(binding)) continue;
		if ((local[chat.sessionId] ?? 0) < chat.updatedAt) continue;
		marks.push({ terminalId: binding.terminalId, at: binding.lastEventAt });
	}
	return marks.filter((mark) => (sent.get(mark.terminalId) ?? 0) < mark.at);
}
