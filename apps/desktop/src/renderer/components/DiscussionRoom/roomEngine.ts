import type {
	Live,
	NewRoom,
	RoomListEntry,
	WatchResult,
} from "@superset/host-service";
import {
	activeMembers,
	checkNickname,
	MAX_MEMBERS,
	type PauseReason,
	type Room,
	type RoomMember,
	type RoomMode,
	type TurnOrder,
	topicTitle,
} from "@superset/host-service/discussion-rooms";
import { useEffect, useRef } from "react";
import { getHostServiceClientByUrl } from "renderer/lib/host-service-client";
import { electronTrpcClient } from "renderer/lib/trpc-client";
import { create } from "zustand";

/**
 * Discussion rooms run on the host of their workspace (host-service), so a
 * discussion goes on with the app closed. This is the client: it long-polls
 * each host for its rooms and sends the moderator's actions there.
 */

export type NewMember = NewRoom["members"][number];

export const SELECTED_KEY = "paradev.discussionRoom.selected";

export const isLive = (room: Pick<Room, "status">) =>
	room.status === "running" || room.status === "summarizing";

/** What a notification says when a discussion stops by itself. */
const STOP_NOTICE: Partial<Record<PauseReason, string>> = {
	rounds: "设定的轮数讨论完了：可以继续，或者请一位来总结",
	converged: "议题都已一致：可以请一位来总结",
	summary: "总结写好了",
	research: "大家调研完了，有人在问你",
	error: "讨论出错，已暂停",
	waiting: "等你安排下一位发言",
};

function notifyStopped(room: Room) {
	const body = room.pauseReason ? STOP_NOTICE[room.pauseReason] : undefined;
	if (!body) return;
	// Opening the page from the notification lands on this room.
	if (!useRoomsStore.getState().pageOpen) {
		localStorage.setItem(SELECTED_KEY, room.id);
		useRoomsStore.setState({ selectedId: room.id });
	}
	void electronTrpcClient.notifications.showNative
		.mutate({
			title: "讨论室",
			subtitle: topicTitle(room.topic),
			body,
			silent: false,
			clickPath: "/discussion",
		})
		.catch(() => undefined);
}
/** A room as the page holds it; only the selected one has its messages. */
export type ListedRoom = Room &
	Partial<Pick<RoomListEntry, "lastActivityAt" | "preview" | "asking">>;

interface RoomsState {
	loaded: boolean;
	loadError: string | null;
	/** The selected room in full; the others without their messages. */
	rooms: Record<string, ListedRoom>;
	/** Who speaks next and who is speaking right now. */
	live: Record<string, Live>;
	/** Room id -> the host it runs on. */
	hostOf: Record<string, string>;
	/** The room shown on the page; it alone is fetched in full. */
	selectedId: string | null;
	/** The discussion page is on screen. */
	pageOpen: boolean;
}

export const useRoomsStore = create<RoomsState>(() => ({
	loaded: false,
	loadError: null,
	rooms: {},
	live: {},
	hostOf: {},
	selectedId: localStorage.getItem(SELECTED_KEY),
	pageOpen: false,
}));

const messageOf = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

const hostRooms = (url: string) =>
	getHostServiceClientByUrl(url).discussionRooms;

function requireRoom(id: string) {
	const room = useRoomsStore.getState().rooms[id];
	const url = useRoomsStore.getState().hostOf[id];
	if (!room || !url) throw new Error("这个讨论已经不存在了");
	return { room, api: hostRooms(url) };
}

// ------------------------------------------------------------------ sync

/** What each host last said, so one failing host doesn't hide the others. */
const hostErrors = new Map<string, string | null>();

function apply(url: string, result: WatchResult, wanted: string | null) {
	hostErrors.set(url, null);
	const stopped: Room[] = [];
	useRoomsStore.setState((s) => {
		const rooms = { ...s.rooms };
		const hostOf = { ...s.hostOf };
		const live = { ...s.live };
		for (const [id, host] of Object.entries(s.hostOf))
			if (host === url) {
				delete rooms[id];
				delete hostOf[id];
				delete live[id];
			}
		for (const entry of result.rooms) {
			const full = entry.id === wanted ? result.room : null;
			const { lastActivityAt, preview, asking } = entry;
			rooms[entry.id] = full
				? { ...full, lastActivityAt, preview, asking }
				: { ...entry, messages: [], issues: [] };
			const before = s.rooms[entry.id];
			if (before && isLive(before) && !isLive(entry))
				stopped.push(rooms[entry.id] as Room);
			hostOf[entry.id] = url;
			live[entry.id] = result.live[entry.id] ?? { queue: [], speaking: [] };
		}
		return { rooms, hostOf, live, loaded: true, loadError: null };
	});
	for (const room of stopped) notifyStopped(room);
}

function failed(url: string, error: unknown) {
	hostErrors.set(url, messageOf(error));
	const errors = [...hostErrors.values()];
	if (errors.every((e) => e !== null))
		useRoomsStore.setState({ loaded: true, loadError: errors[0] ?? null });
}

interface Poller {
	stop(): void;
	/** Ask again now, e.g. for a newly selected room. */
	refresh(): void;
}

function poll(url: string, selected: { current: string | null }): Poller {
	let stopped = false;
	let since = -1;
	let controller: AbortController | null = null;
	void (async () => {
		let failures = 0;
		while (!stopped) {
			controller = new AbortController();
			const wanted = selected.current;
			try {
				const result = await hostRooms(url).watch.query(
					{ since, roomId: wanted },
					{ signal: controller.signal },
				);
				if (stopped) return;
				failures = 0;
				since = result.version;
				// The selection moved while this was out: ask again for the new one.
				if (wanted !== selected.current) since = -1;
				apply(url, result, wanted);
			} catch (error) {
				if (stopped) return;
				if (controller.signal.aborted) continue;
				failed(url, error);
				failures++;
				since = -1;
				await new Promise((r) =>
					setTimeout(r, Math.min(10_000, 1000 * failures)),
				);
			}
		}
	})();
	return {
		stop() {
			stopped = true;
			controller?.abort();
		},
		refresh() {
			since = -1;
			controller?.abort();
		},
	};
}

/** Keeps the store in step with the rooms on these hosts. */
export function useRoomsSync(
	hostUrls: readonly string[],
	selectedId: string | null,
) {
	const selected = useRef(selectedId);
	selected.current = selectedId;
	const pollers = useRef<Poller[]>([]);
	const key = [...new Set(hostUrls)].sort().join("\n");
	useEffect(() => {
		const urls = key ? key.split("\n") : [];
		if (urls.length === 0) useRoomsStore.setState({ loaded: true });
		pollers.current = urls.map((url) => poll(url, selected));
		return () => {
			for (const p of pollers.current) p.stop();
			for (const url of urls) hostErrors.delete(url);
		};
	}, [key]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: selectedId is what changed
	useEffect(() => {
		for (const p of pollers.current) p.refresh();
	}, [selectedId]);
}

let migrating: Promise<void> | null = null;

/** Rooms this app kept on disk before rooms moved to hosts go to their host. */
export function migrateLocalRooms(
	resolveHost: (room: Pick<Room, "hostId" | "organizationId">) => string | null,
): Promise<void> {
	migrating ??= (async () => {
		const local =
			(await electronTrpcClient.discussionRooms.list.query()) as Room[];
		for (const room of local) {
			const url = resolveHost(room);
			if (!url) continue;
			try {
				await hostRooms(url).import.mutate({ room });
				await electronTrpcClient.discussionRooms.delete.mutate({ id: room.id });
			} catch (error) {
				console.warn(
					"[discussion-room] could not move a room to its host",
					error,
				);
			}
		}
	})()
		.catch((error) =>
			console.warn("[discussion-room] reading local rooms failed", error),
		)
		// Rooms whose host wasn't reachable yet get another go next time.
		.finally(() => {
			migrating = null;
		});
	return migrating;
}

// ------------------------------------------------------------------ actions

export async function createRoom(
	hostUrl: string,
	input: NewRoom,
	start: boolean,
): Promise<string> {
	return hostRooms(hostUrl).create.mutate({ ...input, start });
}

/** Throws at once when the topic is empty, so a dialog can show it. */
export function updateRoom(
	id: string,
	fields: { topic?: string; mode?: RoomMode; turnOrder?: TurnOrder },
) {
	if (fields.topic !== undefined && !fields.topic.trim())
		throw new Error("话题不能为空");
	return requireRoom(id).api.update.mutate({ id, ...fields });
}

export function deleteRoom(id: string) {
	return requireRoom(id).api.delete.mutate({ id });
}

/** Throws at once on a bad nickname or a full room, so a dialog can show it. */
export function addMember(id: string, member: NewMember) {
	const { room, api } = requireRoom(id);
	const members = activeMembers(room);
	if (members.length >= MAX_MEMBERS)
		throw new Error(`最多 ${MAX_MEMBERS} 位参与者`);
	checkNickname(
		member.nickname,
		members.map((m) => m.nickname),
	);
	return api.addMember.mutate({ id, member });
}

export function renameMember(id: string, memberId: string, nickname: string) {
	const { room, api } = requireRoom(id);
	checkNickname(
		nickname,
		activeMembers(room)
			.filter((m: RoomMember) => m.id !== memberId)
			.map((m) => m.nickname),
	);
	return api.renameMember.mutate({ id, memberId, nickname });
}

export const removeMember = (id: string, memberId: string) =>
	requireRoom(id).api.removeMember.mutate({ id, memberId });

export const startRounds = (id: string, rounds?: number) =>
	requireRoom(id).api.startRounds.mutate({ id, rounds });

export const retrySpeaker = (id: string, memberId: string) =>
	requireRoom(id).api.retrySpeaker.mutate({ id, memberId });

export const speakNow = (id: string, memberId: string) =>
	requireRoom(id).api.speakNow.mutate({ id, memberId });

export function postMessage(id: string, text: string) {
	if (!text.trim()) return;
	return requireRoom(id).api.postMessage.mutate({ id, text });
}

export const stopRoom = (id: string) => requireRoom(id).api.stop.mutate({ id });

export const summarize = (id: string, memberId: string) =>
	requireRoom(id).api.summarize.mutate({ id, memberId });
