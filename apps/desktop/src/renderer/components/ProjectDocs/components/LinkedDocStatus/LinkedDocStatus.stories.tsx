import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { LinkedDocStatus } from "./LinkedDocStatus";

const meta = {
	component: LinkedDocStatus,
	args: { status: "searching", onOpenInBrowser: fn() },
	decorators: [
		(Story) => (
			<div className="flex h-60 w-[480px] flex-col items-center justify-center gap-2 text-muted-foreground text-xs">
				<Story />
			</div>
		),
	],
} satisfies Meta<typeof LinkedDocStatus>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Searching: Story = {};

export const Offline: Story = { args: { status: "offline" } };

export const Missing: Story = {
	args: { status: "missing" },
	play: async ({ args, canvasElement }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "在浏览器打开" }),
		);
		await expect(args.onOpenInBrowser).toHaveBeenCalledOnce();
	},
};
