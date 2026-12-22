import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, spyOn, userEvent, waitFor, within } from "storybook/test";
import { SpaceRow } from "./SpaceRow";

const meta = {
	component: SpaceRow,
	args: {
		name: "难度标签",
		description: "轨迹难度标签的设计、校准与上线进展",
		documentCount: 6,
		active: false,
		onSelect: fn(),
	},
	decorators: [
		(Story) => (
			<div className="w-60">
				<Story />
			</div>
		),
	],
} satisfies Meta<typeof SpaceRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
	play: async ({ args, canvasElement }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: /^难度标签/ }),
		);
		await expect(args.onSelect).toHaveBeenCalledOnce();
	},
};

export const Active: Story = {
	args: { active: true },
};

export const CopiedName: Story = {
	args: { description: null },
	play: async ({ args, canvasElement }) => {
		const write = spyOn(navigator.clipboard, "writeText").mockResolvedValue();
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: /^复制空间名称/ }),
		);
		await waitFor(() => expect(write).toHaveBeenCalledWith("难度标签"));
		await expect(args.onSelect).not.toHaveBeenCalled();
	},
};

export const LongName: Story = {
	args: {
		active: true,
		name: "回流例行化打标平台标签版本同步与打标策略评审归档",
		documentCount: 128,
	},
};
