import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	act,
	cleanup,
	fireEvent,
	render,
	waitFor,
} from "@testing-library/react";
import { TRPCClientError, type TRPCLink } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import type { AppRouter } from "lib/trpc/routers";
import type { LocalWebAppStatus } from "lib/trpc/routers/local-web-apps";
import type { ReactNode } from "react";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { browserRuntimeRegistry } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/BrowserPane/browserRuntimeRegistry";
import { LocalServiceWebAppPage } from "./LocalServiceWebAppPage";
import { WebAppPageShell } from "./WebAppPageShell";

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousActEnvironment = actGlobal.IS_REACT_ACT_ENVIRONMENT;
actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
const disposers: Array<() => void> = [];

afterEach(() => {
	cleanup();
	for (const dispose of disposers.splice(0).reverse()) dispose();
});
afterAll(() => {
	actGlobal.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
});

const EMPTY_STATE = browserRuntimeRegistry.getState("test:no-guest");
const Icon = () => null;
const PANE_ID = "test:sidebar-web-app";
const HOME = "http://127.0.0.1:8080/";
const SERVICE: LocalWebAppStatus = {
	id: "omnilogue",
	name: "History Viewer",
	url: "http://127.0.0.1:3727/",
	displayUrl: "http://127.0.0.1:3727/",
	port: 3727,
	running: true,
	binaryAvailable: true,
	error: null,
};

function makeHarness({
	initialService = SERVICE,
	restartedService = SERVICE,
	loadError = false,
}: {
	initialService?: LocalWebAppStatus;
	restartedService?: LocalWebAppStatus;
	loadError?: boolean;
} = {}) {
	const guests = new Map<
		string,
		{ overlay: HTMLElement; currentUrl: string }
	>();
	const attach = spyOn(browserRuntimeRegistry, "attach").mockImplementation(
		(id, _placeholder, initialUrl) => {
			if (!guests.has(id)) {
				const overlay = document.createElement("div");
				document.body.append(overlay);
				guests.set(id, { overlay, currentUrl: initialUrl });
			}
		},
	);
	const detach = spyOn(browserRuntimeRegistry, "detach").mockImplementation(
		() => {},
	);
	const destroy = spyOn(browserRuntimeRegistry, "destroy").mockImplementation(
		(id) => {
			guests.get(id)?.overlay.remove();
			guests.delete(id);
		},
	);
	const overlay = spyOn(
		browserRuntimeRegistry,
		"getOverlayContainer",
	).mockImplementation((id) => guests.get(id)?.overlay ?? null);
	const state = spyOn(browserRuntimeRegistry, "getState").mockReturnValue(
		loadError
			? {
					...EMPTY_STATE,
					error: {
						code: -102,
						description: "ERR_CONNECTION_REFUSED",
						url: SERVICE.url,
					},
				}
			: EMPTY_STATE,
	);
	const changes = spyOn(
		browserRuntimeRegistry,
		"onStateChange",
	).mockImplementation(() => () => {});
	const navigate = spyOn(browserRuntimeRegistry, "navigate").mockImplementation(
		(id, url) => {
			const guest = guests.get(id);
			if (guest) guest.currentUrl = url;
		},
	);
	const reload = spyOn(browserRuntimeRegistry, "reload").mockImplementation(
		() => {},
	);
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false, gcTime: Infinity } },
	});
	const startRequests: unknown[] = [];
	const link: TRPCLink<AppRouter> =
		() =>
		({ op }) =>
			observable((observer) => {
				let data: unknown;
				switch (op.path) {
					case "window.getPlatform":
						data = "darwin";
						break;
					case "window.getZoomFactor":
						data = 1;
						break;
					case "localWebApps.resolve":
						data = initialService;
						break;
					case "localWebApps.ensureRunning":
						startRequests.push(op.input);
						data = restartedService;
						break;
					default:
						observer.error(
							new TRPCClientError(`Unexpected procedure: ${op.path}`),
						);
						return;
				}
				observer.next({ result: { data } });
				observer.complete();
			});
	const client = electronTrpc.createClient({ links: [link] });
	disposers.push(() => {
		queryClient.clear();
		for (const guest of guests.values()) guest.overlay.remove();
		for (const stub of [
			attach,
			detach,
			destroy,
			overlay,
			state,
			changes,
			navigate,
			reload,
		]) {
			stub.mockRestore();
		}
	});

	const wrap = (children: ReactNode) => (
		<QueryClientProvider client={queryClient}>
			<electronTrpc.Provider client={client} queryClient={queryClient}>
				{children}
			</electronTrpc.Provider>
		</QueryClientProvider>
	);
	const page = (url: string) =>
		wrap(
			<WebAppPageShell
				paneId={PANE_ID}
				title="Test app"
				icon={Icon}
				url={url}
			/>,
		);
	const servicePage = () =>
		wrap(
			<LocalServiceWebAppPage
				appId="omnilogue"
				title="History Viewer"
				icon={Icon}
				offlineHint="Service offline"
			/>,
		);
	return {
		guests,
		navigate,
		reload,
		page,
		servicePage,
		startRequests,
		queryClient,
	};
}

describe("WebAppPageShell configured URL lifecycle", () => {
	test("the initial src is sufficient; mounting does not navigate an unready guest", async () => {
		const harness = makeHarness();
		await act(async () => render(harness.page(HOME)));
		expect(harness.guests.get(PANE_ID)?.currentUrl).toBe(HOME);
		expect(harness.navigate).not.toHaveBeenCalled();
	});

	test("returning to an unchanged app preserves its parked subpage", async () => {
		const harness = makeHarness();
		const view = render(harness.page(HOME));
		const guest = harness.guests.get(PANE_ID);
		if (!guest) throw new Error("Guest was not attached");
		guest.currentUrl = `${HOME}work-in-progress`;
		view.unmount();

		await act(async () => render(harness.page(HOME)));
		expect(harness.guests.get(PANE_ID)).toBe(guest);
		expect(guest.currentUrl).toBe(`${HOME}work-in-progress`);
	});

	test("editing the configured URL while visible opens the new address", async () => {
		const harness = makeHarness();
		const view = render(harness.page(HOME));
		await act(async () => view.rerender(harness.page(`${HOME}new-home`)));
		expect(harness.guests.get(PANE_ID)?.currentUrl).toBe(`${HOME}new-home`);
	});

	test("a URL edit made while hidden takes effect on the next attach", async () => {
		const harness = makeHarness();
		const view = render(harness.page(HOME));
		view.unmount();

		await act(async () => render(harness.page(`${HOME}new-home`)));
		expect(harness.guests.get(PANE_ID)?.currentUrl).toBe(`${HOME}new-home`);
	});
});

describe("LocalServiceWebAppPage restart", () => {
	test("retries the failed guest when the service recovers at the same URL", async () => {
		const harness = makeHarness({ loadError: true });
		const view = render(harness.servicePage());
		const retry = await view.findByRole("button", { name: "启动并重试" });
		fireEvent.click(retry);
		await waitFor(() => expect(harness.startRequests).toHaveLength(1));
		await waitFor(() => expect(harness.queryClient.isMutating()).toBe(0));
		expect(harness.reload).toHaveBeenCalledTimes(1);
		expect(harness.reload).toHaveBeenCalledWith("rail-webapp:omnilogue");
	});

	test("does not reload a guest when the service still reports offline", async () => {
		const harness = makeHarness({
			loadError: true,
			restartedService: { ...SERVICE, running: false, error: "Still offline" },
		});
		const view = render(harness.servicePage());
		fireEvent.click(await view.findByRole("button", { name: "启动并重试" }));
		await waitFor(() => expect(harness.startRequests).toHaveLength(1));
		await waitFor(() => expect(harness.queryClient.isMutating()).toBe(0));
		expect(harness.reload).not.toHaveBeenCalled();
	});

	test("the first successful startup attaches a guest without reloading it", async () => {
		const harness = makeHarness({
			initialService: { ...SERVICE, running: false },
		});
		const view = render(harness.servicePage());
		fireEvent.click(await view.findByRole("button", { name: "启动服务" }));
		await waitFor(() => expect(harness.startRequests).toHaveLength(1));
		await waitFor(() =>
			expect(harness.guests.get("rail-webapp:omnilogue")?.currentUrl).toBe(
				SERVICE.url,
			),
		);
		expect(harness.reload).not.toHaveBeenCalled();
	});
});
