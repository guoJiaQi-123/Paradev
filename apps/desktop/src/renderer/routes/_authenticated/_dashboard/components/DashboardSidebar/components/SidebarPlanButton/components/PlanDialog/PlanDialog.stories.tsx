import type { Meta, StoryObj } from "@storybook/react-vite";
import { HostWorkspacesContext } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { expect, fn, screen, spyOn } from "storybook/test";
import { SidebarStoryFrame } from "../../../../storybook/SidebarStoryFrame";
import { PlanDialog } from "./PlanDialog";
import { HOST_WORKSPACES, PLAN } from "./storybook/planFixtures";

const realFetch = globalThis.fetch;

const meta = {
	component: PlanDialog,
	args: { open: true, onOpenChange: fn() },
	beforeEach: () => {
		spyOn(globalThis, "fetch").mockImplementation(async (input, init) =>
			String(input).includes("/api/daily-plan")
				? Response.json(PLAN)
				: realFetch(input, init),
		);
	},
	decorators: [
		(Story) => (
			<SidebarStoryFrame>
				<HostWorkspacesContext.Provider value={HOST_WORKSPACES}>
					<Story />
				</HostWorkspacesContext.Provider>
			</SidebarStoryFrame>
		),
	],
} satisfies Meta<typeof PlanDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Today: Story = {
	play: async () => {
		await screen.findByText("回流例行化打标平台同步最新标签版本和打标策略");
		await expect(screen.getByRole("dialog")).toBeVisible();
	},
};
