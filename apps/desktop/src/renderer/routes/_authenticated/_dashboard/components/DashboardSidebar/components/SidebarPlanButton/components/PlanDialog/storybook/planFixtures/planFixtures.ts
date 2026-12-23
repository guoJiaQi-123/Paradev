import type { ComponentProps } from "react";
import type { TodayPlan } from "renderer/components/DailyPlan/hooks/useTodayPlan";
import type {
	PlanItem,
	PlanSessionLine,
} from "renderer/components/DailyPlan/types";
import type { HostWorkspacesContext } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";

type HostWorkspaces = NonNullable<
	ComponentProps<typeof HostWorkspacesContext.Provider>["value"]
>;
type HostWorkspace = HostWorkspaces["workspaces"][number];

const workspace = (
	id: string,
	name: string,
	fields: Partial<HostWorkspace> = {},
) =>
	({
		id,
		name,
		branch: id,
		hostId: "devbox",
		projectId: "vetta",
		type: "worktree",
		tags: [],
		lastActivityAt: null,
		archivedAt: null,
		archiveReason: null,
		hostReachable: true,
		...fields,
	}) as HostWorkspace;

const LIVE = [
	workspace("trend", "梳理线上回流趋势平台打标任务现状"),
	workspace("relay", "SuperRelay dogfooding 模型链路"),
	workspace("cases", "看 case"),
	workspace("taxonomy", "bad case 分类体系调研", { tags: ["bad case"] }),
	workspace("skills", "skill 整理优化"),
	workspace("difficulty", "难度标签"),
];
const ARCHIVED = [
	workspace("relay-old", "SuperRelay HDFS 摸底", { archivedAt: 1 }),
];

export const HOST_WORKSPACES: HostWorkspaces = {
	workspaces: LIVE,
	archivedWorkspaces: ARCHIVED,
	findWorkspace: (id) => LIVE.find((ws) => ws.id === id),
	isReady: true,
	hostsSettled: true,
	cache: {
		resolveHostUrl: () => null,
		isSandboxHost: () => false,
		upsertWorkspace: () => {},
		removeWorkspace: () => {},
		invalidateHost: () => {},
		hasLiveTargets: false,
		refetchAll: async () => {},
	},
};

const goal = (
	id: string,
	title: string,
	fields: Partial<PlanItem> = {},
): PlanItem => ({
	id,
	title,
	priority: "P0",
	status: "in_progress",
	...fields,
});

const chat = (
	workspaceId: string,
	id: string,
	title: string,
	turns: number,
	running = false,
): PlanSessionLine => ({
	workspaceId,
	workspace: workspaceId,
	chatSessionId: `chat-${id}`,
	terminalId: id,
	title,
	turns,
	running,
});

export const PLAN: TodayPlan = {
	day: {
		date: "2026-12-22",
		items: [
			goal("g1", "回流例行化打标平台同步最新标签版本和打标策略", {
				recurringId: "rule",
				workspaces: [{ id: "trend", name: "旧名字" }],
			}),
			goal("g2", "SuperRelay dogfooding 模型链路梳理清楚", {
				workspaces: [
					{ id: "relay-old", name: "SuperRelay HDFS 摸底" },
					{ id: "relay", name: "SuperRelay" },
				],
			}),
			goal("g3", "看 case", {
				status: "todo",
				workspaces: [{ id: "cases", name: "看 case" }],
				groups: [
					{
						id: "f",
						name: "回流 bad case",
						tag: "bad case",
						projectId: "vetta",
					},
				],
			}),
			goal("g4", "合并一个 11.0 版本的 Badpattern", { status: "todo" }),
		],
		unplanned: [],
		tomorrow: [],
		reviewNote: "",
		updatedAt: "2026-12-22T00:00:00Z",
	},
	carryOver: { fromDate: null, items: [] },
	projects: [goal("w1", "难度标签", { priority: "P2" })],
	activity: {
		goals: {
			g1: [chat("trend", "t1", "核对标签版本", 4, true)],
			g2: [
				chat("relay", "t2", "梳理 SuperRelay dogfooding HDFS 数据", 5),
				chat("relay", "t3", "Codex 会话", 1),
			],
		},
		unplanned: [
			{
				workspaceId: "skills",
				name: "skill 整理优化",
				sessions: [chat("skills", "t4", "整理 skill", 5)],
			},
		],
	},
	reviewDraft: [],
	longRunning: [],
};
