import { describe, expect, test } from "bun:test";
import { hostSawChat, planSeenPush } from "./seenMarks";

describe("planSeenPush", () => {
	const bindings = [
		{ terminalId: "t-read-here", lastEventAt: 100, seenAt: 50 },
		{ terminalId: "t-old-host", lastEventAt: 100 },
		{
			terminalId: "t-chat-read-here",
			chatSessionId: "chat-read-here",
			lastEventAt: 200,
			seenAt: null,
		},
		{
			terminalId: "t-chat-unread",
			chatSessionId: "chat-unread",
			lastEventAt: 300,
			seenAt: null,
		},
	];
	const chats = [
		{ sessionId: "chat-read-here", status: "idle", updatedAt: 205 },
		{ sessionId: "chat-unread", status: "idle", updatedAt: 305 },
	];
	const local = {
		"t-read-here": 100,
		"t-old-host": 100,
		"chat-read-here": 205,
		"chat-unread": 150,
	};

	test("sends read terminals and read chats as their binding's terminal", () => {
		expect(planSeenPush({ bindings, chats, local, sent: new Map() })).toEqual([
			{ terminalId: "t-read-here", at: 100 },
			{ terminalId: "t-chat-read-here", at: 200 },
		]);
	});

	test("does not send a mark twice", () => {
		expect(
			planSeenPush({
				bindings,
				chats,
				local,
				sent: new Map([
					["t-read-here", 100],
					["t-chat-read-here", 200],
				]),
			}),
		).toEqual([]);
	});
});

test("hostSawChat needs the mark to reach the last event", () => {
	expect(hostSawChat({ terminalId: "t", lastEventAt: 10, seenAt: 10 })).toBe(
		true,
	);
	expect(hostSawChat({ terminalId: "t", lastEventAt: 10, seenAt: 9 })).toBe(
		false,
	);
	expect(hostSawChat({ terminalId: "t", lastEventAt: 10 })).toBe(false);
});
