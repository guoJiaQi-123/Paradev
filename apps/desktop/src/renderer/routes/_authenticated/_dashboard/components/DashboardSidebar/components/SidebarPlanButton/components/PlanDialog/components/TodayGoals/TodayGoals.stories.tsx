import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ComponentProps } from "react";
import type { TodayPlan } from "renderer/components/DailyPlan/hooks/useTodayPlan";
import type {
	PlanItem,
	PlanSessionLine,
} from "renderer/components/DailyPlan/types";
import { HostWorkspacesContext } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { SidebarStoryFrame } from "../../../../../../storybook/SidebarStoryFrame";
import { TodayGoals } from "./TodayGoals";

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

const HOST_WORKSPACES: HostWorkspaces = {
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

const PLAN: TodayPlan = {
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

const meta = {
	component: TodayGoals,
	args: {
		plan: PLAN,
		busy: false,
		run: fn(async () => true),
		onOpenPlan: fn(),
		onOpenWorkspace: fn(),
		onLink: fn(),
		onUnlink: fn(),
		onCreateWorkspace: fn(),
	},
	decorators: [
		(Story) => (
			<SidebarStoryFrame>
				<HostWorkspacesContext.Provider value={HOST_WORKSPACES}>
					<div className="w-[500px] rounded-xl border bg-background">
						<Story />
					</div>
				</HostWorkspacesContext.Provider>
			</SidebarStoryFrame>
		),
	],
} satisfies Meta<typeof TodayGoals>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LinkedGoals: Story = {
	play: async ({ canvasElement, args }) => {
		const canvas = within(canvasElement);
		await userEvent.click(
			await canvas.findByRole("button", { name: /^梳理线上回流趋势平台/ }),
		);
		expect(args.onOpenWorkspace).toHaveBeenLastCalledWith("trend", undefined);
		await userEvent.click(canvas.getByRole("button", { name: "核对标签版本" }));
		expect(args.onOpenWorkspace).toHaveBeenLastCalledWith(
			"trend",
			expect.objectContaining({ chatSessionId: "chat-t1" }),
		);
		expect(canvas.getByRole("button", { name: /分类体系调研/ })).toBeVisible();
		await userEvent.click(
			canvas.getByRole("button", { name: "解除关联「看 case」" }),
		);
		expect(args.onUnlink).toHaveBeenCalledWith(
			expect.objectContaining({ id: "g3" }),
			{ id: "cases", name: "看 case" },
		);
	},
};

export const PickingAWorkspace: Story = {
	play: async ({ canvasElement, args }) => {
		await userEvent.click(
			await within(canvasElement).findByRole("button", { name: "关联" }),
		);
		const body = within(document.body);
		const options = async () =>
			(await body.findAllByRole("option")).map((option) => option.textContent);
		await waitFor(async () =>
			expect((await options())[0]).toContain("skill 整理优化"),
		);
		expect((await options()).join()).not.toContain("摸底");
		await userEvent.type(body.getByRole("combobox"), "难度");
		await waitFor(async () => expect(await options()).toHaveLength(1));
		await userEvent.keyboard("{Enter}");
		expect(args.onLink).toHaveBeenCalledWith(
			"day",
			expect.objectContaining({ id: "g4" }),
			{ id: "difficulty", name: "难度标签" },
		);
	},
};

export const FilingUnplannedWork: Story = {
	play: async ({ canvasElement, args }) => {
		await userEvent.click(
			await within(canvasElement).findByRole("button", {
				name: "把「skill 整理优化」归到目标",
			}),
		);
		const goalOfWeek = await within(document.body).findByRole("menuitem", {
			name: "难度标签",
		});
		await userEvent.click(goalOfWeek);
		expect(args.onLink).toHaveBeenCalledWith(
			"week",
			expect.objectContaining({ id: "w1" }),
			{ id: "skills", name: "skill 整理优化" },
		);
	},
};
