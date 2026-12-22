import { describe, expect, it } from "bun:test";
import { type PlanActivity, planDate, recordActivity } from "./plan-activity";

const at = (iso: string) => Date.parse(iso);
const event = (
	eventType: "Start" | "Stop" | "PermissionRequest",
	occurredAt: number,
	title: string | null = null,
) => ({
	workspaceId: "ws",
	workspace: "难度标签",
	terminalId: "t1",
	eventType,
	occurredAt,
	agent: "codex",
	title,
});

describe("recordActivity", () => {
	it("counts finished turns on the Beijing day and keeps the title", () => {
		const activity: PlanActivity = { days: {} };
		recordActivity(activity, event("Start", at("2026-12-11T16:30:00Z")));
		recordActivity(
			activity,
			event("PermissionRequest", at("2026-12-11T16:31:00Z")),
		);
		recordActivity(
			activity,
			event("Stop", at("2026-12-11T16:40:00Z"), "批量复跑"),
		);
		recordActivity(activity, event("Start", at("2026-12-11T16:50:00Z")));
		expect(planDate(at("2026-12-11T16:30:00Z"))).toBe("2026-12-12");
		expect(activity.days["2026-12-12"]?.ws?.sessions.t1).toEqual({
			agent: "codex",
			title: "批量复跑",
			turns: 1,
			lastAt: at("2026-12-11T16:50:00Z"),
			running: true,
		});
	});

	it("keeps the chat to open and stops a turn that ran past midnight", () => {
		const activity: PlanActivity = { days: {} };
		recordActivity(activity, {
			...event("Start", at("2026-12-11T15:50:00Z")),
			chatSessionId: "chat-1",
			tags: ["bad case"],
		});
		recordActivity(activity, {
			...event("Stop", at("2026-12-11T16:10:00Z")),
			chatSessionId: "chat-1",
		});
		expect(activity.days["2026-12-11"]?.ws?.sessions.t1?.running).toBe(false);
		expect(activity.days["2026-12-11"]?.ws?.tags).toEqual(["bad case"]);
		expect(activity.days["2026-12-12"]?.ws?.sessions.t1?.chatSessionId).toBe(
			"chat-1",
		);
	});

	it("keeps two weeks", () => {
		const activity: PlanActivity = { days: {} };
		for (let day = 1; day <= 16; day += 1)
			recordActivity(
				activity,
				event("Start", at(`2026-12-${String(day).padStart(2, "0")}T04:00:00Z`)),
			);
		expect(Object.keys(activity.days)).toHaveLength(14);
		expect(activity.days["2026-12-02"]).toBeUndefined();
	});
});
