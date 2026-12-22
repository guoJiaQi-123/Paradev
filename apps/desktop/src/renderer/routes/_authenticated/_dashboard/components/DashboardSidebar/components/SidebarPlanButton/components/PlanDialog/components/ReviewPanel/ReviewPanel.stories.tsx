import type { Meta, StoryObj } from "@storybook/react-vite";
import { EMPTY_INSIGHTS } from "renderer/components/DailyPlan/types";
import { expect, fn, within } from "storybook/test";
import { ReviewPanel } from "./ReviewPanel";

const LINK = `https://example.com/wiki/${"DWNywJAaU".repeat(8)}`;

const meta = {
	component: ReviewPanel,
	args: {
		plan: {
			...EMPTY_INSIGHTS,
			day: {
				date: "2026-12-22",
				items: [],
				unplanned: [],
				tomorrow: [],
				reviewNote: "",
				updatedAt: "2026-12-22T00:00:00Z",
			},
			carryOver: { fromDate: null, items: [] },
			reviewDraft: [
				"- 推进：回流例行化打标平台（核对标签版本）",
				`- 计划外：读文档（看下 ${LINK}）`,
			],
		},
		busy: false,
		learned: "",
		next: "",
		onLearnedChange: fn(),
		onNextChange: fn(),
		onSave: fn(),
	},
	decorators: [
		(Story) => (
			<div className="h-[520px] w-[320px]">
				<Story />
			</div>
		),
	],
} satisfies Meta<typeof ReviewPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LongLinkInTheDraft: Story = {
	play: async ({ canvasElement }) => {
		const line = await within(canvasElement).findByText(/读文档/);
		const panel = canvasElement.querySelector("aside");
		expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
		expect(line.getBoundingClientRect().right).toBeLessThan(
			panel?.getBoundingClientRect().right ?? 0,
		);
	},
};
