import { describe, expect, test } from "bun:test";
import {
	type BroadcastSend,
	broadcastOn,
	otherSenders,
	useTabBroadcastStore,
} from "./TabBroadcastProvider";

describe("tab broadcast", () => {
	test("a battle tab starts on, other tabs off, the user's choice wins", () => {
		expect(broadcastOn({}, "t1", true)).toBe(true);
		expect(broadcastOn({}, "t1", false)).toBe(false);
		expect(broadcastOn({ t1: false }, "t1", true)).toBe(false);
		expect(broadcastOn({ t1: true }, "t1", false)).toBe(true);
	});

	test("a send reaches the tab's other chats, not itself or other tabs", () => {
		const got: string[] = [];
		const send =
			(name: string): BroadcastSend =>
			() =>
				got.push(name);
		const { register } = useTabBroadcastStore.getState();
		register("t1", "a", send("a"));
		const leaveB = register("t1", "b", send("b"));
		register("t1", "c", send("c"));
		register("t2", "d", send("d"));
		const others = () =>
			otherSenders(useTabBroadcastStore.getState().senders, "t1", "a");
		for (const other of others())
			other([], { steer: false, draft: { segments: [], attachments: [] } });
		expect(got).toEqual(["b", "c"]);
		leaveB();
		expect(others()).toHaveLength(1);
	});
});
