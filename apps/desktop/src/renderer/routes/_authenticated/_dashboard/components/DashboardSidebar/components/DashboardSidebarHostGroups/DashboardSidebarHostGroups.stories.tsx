import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { PROJECTS, storyWorkspace } from "../../fixtures";
import { prepareSidebarStory } from "../../storybook/prepareSidebarStory";
import { SidebarStoryFrame } from "../../storybook/SidebarStoryFrame";
import { DashboardSidebarWorkspaceItem } from "../DashboardSidebarWorkspaceItem";
import { DashboardSidebarHostGroups } from "./DashboardSidebarHostGroups";

const onDevbox = {
	hostId: "host-devbox",
	hostType: "remote-device",
} as const;
const ROWS = [
	storyWorkspace({ id: "trend", name: "梳理线上回流趋势平台", ...onDevbox }),
	storyWorkspace({
		id: "offline",
		name: "难度标签",
		...onDevbox,
		hostIsOnline: false,
	}),
	storyWorkspace({
		id: "other",
		name: "看 case",
		...onDevbox,
		hostId: "host-mini",
	}),
];
const PROJECT = PROJECTS[0];

const meta = {
	component: DashboardSidebarHostGroups,
	beforeEach: prepareSidebarStory,
	args: {
		projects: [PROJECT],
		hostInfoByProjectId: new Map([
			[
				PROJECT.id,
				{
					hostId: "host-devbox",
					hostName: "devbox",
					isLocal: false,
					isCloud: false,
					isOnline: true,
				},
			],
		]),
		isFilterActive: false,
		renderProjects: () =>
			ROWS.map((workspace) => (
				<DashboardSidebarWorkspaceItem
					key={workspace.id}
					workspace={workspace}
				/>
			)),
	},
	decorators: [
		(Story) => (
			<SidebarStoryFrame>
				<div className="w-72 bg-sidebar py-2">
					<Story />
				</div>
			</SidebarStoryFrame>
		),
	],
} satisfies Meta<typeof DashboardSidebarHostGroups>;

export default meta;
type Story = StoryObj<typeof meta>;

export const RowsNameOnlyAnotherOrOfflineHost: Story = {
	play: async ({ canvasElement }) => {
		const icons = (name: string) =>
			within(canvasElement)
				.getByText(name)
				.closest('[role="button"]')
				?.querySelectorAll("svg").length ?? 0;
		const plain = icons("梳理线上回流趋势平台");
		await expect(icons("难度标签")).toBe(plain + 1);
		await expect(icons("看 case")).toBe(plain + 1);
	},
};
