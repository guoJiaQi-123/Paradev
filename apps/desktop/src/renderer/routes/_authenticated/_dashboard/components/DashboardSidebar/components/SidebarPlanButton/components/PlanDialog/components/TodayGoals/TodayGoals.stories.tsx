import type { Meta, StoryObj } from "@storybook/react-vite";
import { HostWorkspacesContext } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { SidebarStoryFrame } from "../../../../../../storybook/SidebarStoryFrame";
import { HOST_WORKSPACES, PLAN } from "../../storybook/planFixtures";
import { TodayGoals } from "./TodayGoals";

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
