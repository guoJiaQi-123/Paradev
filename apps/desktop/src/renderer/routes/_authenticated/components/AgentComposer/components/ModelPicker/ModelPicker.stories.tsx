import type { Meta, StoryObj } from "@storybook/react-vite";
import type { SessionConfigOption } from "@superset/chat/protocol";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ComponentProps, type ContextType, useState } from "react";
import { HostWorkspacesContext } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { LocalHostServiceContext } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";
import { ModelPicker } from "./ModelPicker";

const HOST_URL = "http://127.0.0.1:1";
const LOCAL_HOST = {
	machineId: "machine-1",
	activeHostUrl: HOST_URL,
} as unknown as ContextType<typeof LocalHostServiceContext>;
const HOST_WORKSPACES = {
	workspaces: [],
	archivedWorkspaces: [],
	findWorkspace: () => undefined,
	isReady: true,
	hostsSettled: true,
	cache: { resolveHostUrl: () => null },
} as unknown as ContextType<typeof HostWorkspacesContext>;

const MODELS = [
	{ id: "gpt-6.3-astra", label: "GPT-6.3 Astra" },
	{ id: "gpt-6.2-sol", label: "GPT-6.2 Sol" },
	{ id: "gpt-6-astra", label: "GPT-6 Astra" },
	{ id: "magpie/deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash" },
	{ id: "magpie/glm-5.4", label: "GLM 5.4" },
	{ id: "magpie/kimi-k3.1-pro", label: "Kimi K3.1 Pro" },
	{ id: "magpie/doubao-seed-2.1-pro", label: "豆包 Seed 2.1 Pro" },
];
const MODEL_OPTION: SessionConfigOption = {
	id: "model",
	label: "Model",
	category: "model",
	currentValue: "gpt-6.3-astra",
	options: MODELS,
};

function PickerWithData(props: ComponentProps<typeof ModelPicker>) {
	const [open, setOpen] = useState(false);
	const [queryClient] = useState(() => {
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false, staleTime: Infinity } },
		});
		client.setQueryData(["model-display"], {
			agents: {
				codex: {
					hidden: ["magpie/glm-5.4"],
					aliases: { "magpie/deepseek-v4.1-flash": "DS Flash" },
				},
			},
		});
		client.setQueryData(["model-display-catalog", HOST_URL, "codex"], {
			models: MODELS,
		});
		return client;
	});
	return (
		<QueryClientProvider client={queryClient}>
			<LocalHostServiceContext.Provider value={LOCAL_HOST}>
				<HostWorkspacesContext.Provider value={HOST_WORKSPACES}>
					<div className="flex h-[560px] items-end justify-center">
						<ModelPicker {...props} open={open} onOpenChange={setOpen} />
					</div>
				</HostWorkspacesContext.Provider>
			</LocalHostServiceContext.Provider>
		</QueryClientProvider>
	);
}

const meta = {
	component: ModelPicker,
	args: {
		presetId: "codex",
		configOptions: [MODEL_OPTION],
		onSelect: fn(),
		open: false,
		onOpenChange: fn(),
	},
	render: (args) => <PickerWithData {...args} />,
} satisfies Meta<typeof ModelPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DisplaySettings: Story = {
	play: async () => {
		await userEvent.click(
			await screen.findByRole("button", { name: /GPT-6.3 Astra/ }),
		);
		await userEvent.click(
			await screen.findByRole("button", { name: "模型设置" }),
		);
		const dialog = await screen.findByRole("dialog");
		// The closing menu gives focus back to its trigger, which must not close the dialog.
		await waitFor(() =>
			expect(document.querySelector('[role="menu"]')).toBeNull(),
		);
		await expect(dialog).toHaveTextContent("显示 6 / 7");
		await expect(screen.getByLabelText("搜索模型")).toHaveFocus();
		await userEvent.keyboard("glm");
		await expect(screen.getAllByRole("switch")).toHaveLength(1);
		await userEvent.keyboard("{Escape}");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await expect(document.body.style.pointerEvents).not.toBe("none");
		await userEvent.click(
			await screen.findByRole("button", { name: /GPT-6.3 Astra/ }),
		);
		await userEvent.click(
			await screen.findByRole("button", { name: "模型设置" }),
		);
		await screen.findByRole("switch", { name: "显示 GLM 5.4" });
	},
};
