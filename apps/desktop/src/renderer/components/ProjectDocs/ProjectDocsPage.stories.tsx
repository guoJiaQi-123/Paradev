import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ContextType } from "react";
import {
	type StoryElectronAnswers,
	StoryElectronTrpcProvider,
} from "renderer/lib/storybook/StoryElectronTrpcProvider";
import { StoryRouter } from "renderer/lib/storybook/StoryRouter";
import { LocalHostServiceContext } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider";
import { expect, waitFor, within } from "storybook/test";
import { ProjectDocsPage } from "./ProjectDocsPage";

const LOCAL_HOST = {
	machineId: "machine-1",
	activeHostUrl: "http://127.0.0.1:1",
} as unknown as ContextType<typeof LocalHostServiceContext>;

const SPACES = [
	{ id: "space-review", name: "Midtrain 质量问题复盘", documentCount: 1 },
	{
		id: "space-label",
		name: "回流打标平台",
		description:
			"十二月增量 15 个批次的前处理、去重、打标与合版进度，以及每个批次的验收记录",
		documentCount: 1,
	},
];
const doc = (id: string, name: string, space: (typeof SPACES)[number]) => ({
	id,
	name,
	projectId: space.id,
	projectName: space.name,
	folderPath: "",
	fileSize: 48_213,
	updatedAt: "2026-12-21T14:46:00.000Z",
});
const KNOWN = [
	doc(
		"doc-old",
		"打标任务现状梳理：标签版本、打标策略、批次进度与遗留问题的完整盘点｜2026-12-20",
		SPACES[1],
	),
];
const UPLOADED = doc("doc-new", "Midtrain 回流数据质量复盘", SPACES[0]);
const LOGIN_ERROR = "未登录飞书或登录已过期，请点「飞书 OAuth 登录」";

function answers(documents: typeof KNOWN, error: string | null) {
	return {
		"projectDocs.snapshot": () => ({ spaces: SPACES, documents: KNOWN }),
		"projectDocs.listSpaces": () => ({ spaces: SPACES, skipped: 0, error }),
		"projectDocs.listDocs": () => ({ documents, skipped: 0, error }),
		"projectDocs.readDoc": () => ({
			url: "data:text/html,<h1>Midtrain</h1>",
			updatedAt: UPLOADED.updatedAt,
			error: null,
		}),
	} satisfies StoryElectronAnswers;
}

const withAnswers =
	(given: StoryElectronAnswers) => (Story: () => React.JSX.Element) => (
		<StoryRouter>
			<LocalHostServiceContext.Provider value={LOCAL_HOST}>
				<StoryElectronTrpcProvider answers={given}>
					<div className="h-[640px] w-[1200px]">
						<Story />
					</div>
				</StoryElectronTrpcProvider>
			</LocalHostServiceContext.Provider>
		</StoryRouter>
	);

const meta = {
	component: ProjectDocsPage,
	beforeEach: () => localStorage.clear(),
	args: { link: { doc: UPLOADED.id } },
	parameters: {
		layoutChecks: {
			wide: "Shows the three columns at a desktop window's width",
		},
	},
} satisfies Meta<typeof ProjectDocsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LinkedReportNewerThanTheList: Story = {
	decorators: [withAnswers(answers([...KNOWN, UPLOADED], null))],
	play: async ({ canvasElement }) => {
		const page = within(canvasElement);
		await waitFor(() =>
			expect(canvasElement.querySelector("iframe")).toHaveAttribute(
				"title",
				UPLOADED.name,
			),
		);
		await expect(
			page.getByRole("button", { name: /^Midtrain 质量问题复盘/ }),
		).toHaveAttribute("aria-current", "true");
	},
};

export const LongTextStaysInItsColumn: Story = {
	args: { link: { doc: "doc-old" } },
	decorators: [withAnswers(answers(KNOWN, null))],
	play: async ({ canvasElement }) => {
		const page = within(canvasElement);
		const copy = await page.findByRole("button", {
			name: "复制空间名称「回流打标平台」",
		});
		await waitFor(() =>
			expect(canvasElement.querySelector("[data-doc-id]")).toBeVisible(),
		);
		const report = canvasElement.querySelector("[data-doc-id]") as HTMLElement;
		for (const row of [copy.parentElement as HTMLElement, report]) {
			const column = row.closest("[data-panel]") as HTMLElement;
			await expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(
				column.getBoundingClientRect().right,
			);
		}
	},
};

export const LinkedReportWhileSignedOut: Story = {
	decorators: [withAnswers(answers(KNOWN, LOGIN_ERROR))],
	play: async ({ canvasElement }) => {
		const page = within(canvasElement);
		await expect(await page.findByText(/会自动打开这份报告/)).toBeVisible();
		await expect(
			page.getByRole("button", { name: "飞书 OAuth 登录" }),
		).toBeVisible();
	},
};

export const LinkedReportDeleted: Story = {
	decorators: [withAnswers(answers(KNOWN, null))],
	play: async ({ canvasElement }) => {
		await expect(
			await within(canvasElement).findByText(/文档台里没有这份报告/),
		).toBeVisible();
	},
};
