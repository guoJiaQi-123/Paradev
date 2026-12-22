import type { UserContent } from "@superset/chat/protocol";
import type { ComposerDraft } from "@superset/chat-ui/PromptInput";
import { Switch } from "@superset/ui/switch";
import { cn } from "@superset/ui/utils";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useId,
	useMemo,
	useRef,
} from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { CHAT_COLUMN_CLASSNAME, CHAT_GUTTER_CLASSNAME } from "../../constants";

export type BroadcastSend = (
	content: UserContent[],
	options: { steer: boolean; draft: ComposerDraft },
) => unknown;

/** A model battle's tab carries this title, and starts with sending to all on. */
export const BATTLE_TAB_TITLE = "模型对战";

interface Seat {
	tabId: string;
	paneId: string;
	battle: boolean;
}

/** On unless the user turned it off; other tabs are off unless turned on. */
export function broadcastOn(
	chosen: Record<string, boolean>,
	tabId: string,
	battle: boolean,
): boolean {
	return chosen[tabId] ?? battle;
}

/** The sends of every other chat in the pane's tab. */
export function otherSenders(
	senders: Record<string, Record<string, BroadcastSend>>,
	tabId: string,
	paneId: string,
): BroadcastSend[] {
	return Object.entries(senders[tabId] ?? {}).flatMap(([id, send]) =>
		id === paneId ? [] : [send],
	);
}

interface TabBroadcastState {
	/** Chats on screen: tab id → pane id → that chat's own send. */
	senders: Record<string, Record<string, BroadcastSend>>;
	/** Tabs whose switch the user flipped. */
	chosen: Record<string, boolean>;
	register: (tabId: string, paneId: string, send: BroadcastSend) => () => void;
	choose: (tabId: string, on: boolean) => void;
}

const MAX_CHOSEN = 100;

export const useTabBroadcastStore = create<TabBroadcastState>()(
	persist(
		(set) => ({
			senders: {},
			chosen: {},
			register: (tabId, paneId, send) => {
				set((s) => ({
					senders: {
						...s.senders,
						[tabId]: { ...s.senders[tabId], [paneId]: send },
					},
				}));
				return () =>
					set((s) => {
						const { [paneId]: _gone, ...rest } = s.senders[tabId] ?? {};
						return { senders: { ...s.senders, [tabId]: rest } };
					});
			},
			choose: (tabId, on) =>
				set((s) => ({
					chosen: Object.fromEntries(
						Object.entries({ ...s.chosen, [tabId]: on }).slice(-MAX_CHOSEN),
					),
				})),
		}),
		{
			name: "chat-tab-broadcast",
			partialize: (s) => ({ chosen: s.chosen }),
		},
	),
);

const SeatContext = createContext<Seat | null>(null);

/** Tells the chat inside which tab it sits in, so it can send to its neighbours. */
export function TabBroadcastProvider({
	tabId,
	paneId,
	battle,
	children,
}: Seat & { children: ReactNode }) {
	const seat = useMemo(
		() => ({ tabId, paneId, battle }),
		[tabId, paneId, battle],
	);
	return <SeatContext.Provider value={seat}>{children}</SeatContext.Provider>;
}

/**
 * Puts the chat's own send where its neighbours can reach it, and wraps the
 * composer's send so that, with the tab's switch on, it goes to every chat in
 * the tab. `enabled` is false while the composer talks to a subagent.
 */
export function useTabBroadcast(
	ownSend: BroadcastSend,
	composerSend: BroadcastSend,
	enabled: boolean,
) {
	const seat = useContext(SeatContext);
	const latest = useRef(ownSend);
	latest.current = ownSend;
	useEffect(
		() =>
			seat
				? useTabBroadcastStore
						.getState()
						.register(seat.tabId, seat.paneId, (content, options) =>
							latest.current(content, options),
						)
				: undefined,
		[seat],
	);
	const count = useTabBroadcastStore((s) =>
		seat ? Object.keys(s.senders[seat.tabId] ?? {}).length : 0,
	);
	const on = useTabBroadcastStore((s) =>
		seat ? broadcastOn(s.chosen, seat.tabId, seat.battle) : false,
	);
	const shown = enabled && seat !== null && count >= 2;
	const send = useCallback<BroadcastSend>(
		(content, options) => {
			const result = composerSend(content, options);
			if (shown && on && seat) {
				const { senders } = useTabBroadcastStore.getState();
				for (const other of otherSenders(senders, seat.tabId, seat.paneId)) {
					other(content, options);
				}
			}
			return result;
		},
		[composerSend, shown, on, seat],
	);
	const bar =
		shown && seat ? (
			<TabBroadcastBar
				count={count}
				on={on}
				onChange={(next) =>
					useTabBroadcastStore.getState().choose(seat.tabId, next)
				}
			/>
		) : null;
	return { send, bar };
}

function TabBroadcastBar({
	count,
	on,
	onChange,
}: {
	count: number;
	on: boolean;
	onChange: (on: boolean) => void;
}) {
	const id = useId();
	return (
		<div className={CHAT_GUTTER_CLASSNAME}>
			<div
				className={cn(
					CHAT_COLUMN_CLASSNAME,
					"flex items-center gap-2 pt-1 text-xs",
					on ? "text-foreground" : "text-muted-foreground",
				)}
			>
				<Switch id={id} checked={on} onCheckedChange={onChange} />
				<label htmlFor={id} className="cursor-pointer">
					{on
						? `同步发送：这里发的消息会同时发给本页全部 ${count} 个对话`
						: "同步发送已关闭：只发给这个对话"}
				</label>
			</div>
		</div>
	);
}
