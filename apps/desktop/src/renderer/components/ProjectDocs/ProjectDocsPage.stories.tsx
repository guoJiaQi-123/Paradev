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
	{ id: "space-label", name: "回流打标平台", documentCount: 1 },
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
const KNOWN = [doc("doc-old", "打标任务现状梳理", SPACES[1])];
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
