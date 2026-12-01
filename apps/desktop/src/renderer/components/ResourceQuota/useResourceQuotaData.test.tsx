import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { TRPCClientError, type TRPCLink } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import type { AppRouter } from "lib/trpc/routers";
import {
	type ElectronRouterOutputs,
	electronTrpc,
} from "renderer/lib/electron-trpc";
import { useResourceQuotaStore } from "renderer/stores/resource-quota";
import { useResourceQuotaData } from "./useResourceQuotaData";

const actGlobal = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousActEnvironment = actGlobal.IS_REACT_ACT_ENVIRONMENT;
actGlobal.IS_REACT_ACT_ENVIRONMENT = true;
const clients: QueryClient[] = [];

afterEach(() => {
	cleanup();
	for (const client of clients.splice(0)) client.clear();
	useResourceQuotaStore.setState({ activeRefreshKeys: [] });
});
afterAll(() => {
	actGlobal.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
});

const snapshot: ElectronRouterOutputs["resourceQuota"]["getSnapshot"] = {
	resources: [],
	collectorAvailable: true,
	backgroundCollectorActive: false,
	generatedAt: 0,
	error: null,
};

function renderQuota() {
	const pending: Array<{ complete: () => void; fail: () => void }> = [];
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false, gcTime: Infinity },
			mutations: { retry: false, gcTime: Infinity },
		},
	});
	clients.push(queryClient);
	const link: TRPCLink<AppRouter> =
		() =>
		({ op }) =>
			observable((observer) => {
				const complete = () => {
					observer.next({ result: { data: snapshot } });
					observer.complete();
				};
				if (op.path === "resourceQuota.getSnapshot") {
					complete();
				} else if (op.path === "resourceQuota.refresh") {
					pending.push({
						complete,
						fail: () => observer.error(new TRPCClientError("Collector failed")),
					});
				} else {
					observer.error(
						new TRPCClientError(`Unexpected procedure: ${op.path}`),
					);
				}
			});
	const client = electronTrpc.createClient({ links: [link] });
	const hook = renderHook(() => useResourceQuotaData(), {
		wrapper: ({ children }) => (
			<QueryClientProvider client={queryClient}>
				<electronTrpc.Provider client={client} queryClient={queryClient}>
					{children}
				</electronTrpc.Provider>
			</QueryClientProvider>
		),
	});
	return { ...hook, pending, queryClient };
}

describe("useResourceQuotaData refresh lifecycle", () => {
	test("each concurrent source refresh releases only its own pending key", async () => {
		const { result, pending, queryClient } = renderQuota();
		act(() => result.current.refreshOne("maso"));
		await waitFor(() => expect(pending).toHaveLength(1));
		act(() => result.current.refreshOne("llmbox"));
		await waitFor(() => expect(pending).toHaveLength(2));

		await act(async () => pending[0]?.complete());
		await waitFor(() => expect(queryClient.isMutating()).toBe(1));
		expect(useResourceQuotaStore.getState().activeRefreshKeys).toEqual([
			"llmbox",
		]);

		await act(async () => pending[1]?.complete());
		await waitFor(() => expect(queryClient.isMutating()).toBe(0));
		expect(useResourceQuotaStore.getState().activeRefreshKeys).toEqual([]);
	});

	test("refresh all releases its key after the initiating view unmounts", async () => {
		const { result, pending, queryClient, unmount } = renderQuota();
		act(() => result.current.refreshAll());
		await waitFor(() => expect(pending).toHaveLength(1));
		unmount();

		await act(async () => pending[0]?.complete());
		await waitFor(() => expect(queryClient.isMutating()).toBe(0));
		expect(useResourceQuotaStore.getState().activeRefreshKeys).toEqual([]);
	});

	test("a rejected refresh also releases its pending key", async () => {
		const { result, pending, queryClient } = renderQuota();
		act(() => result.current.refreshOne("maso"));
		await waitFor(() => expect(pending).toHaveLength(1));

		await act(async () => pending[0]?.fail());
		await waitFor(() => expect(queryClient.isMutating()).toBe(0));
		expect(useResourceQuotaStore.getState().activeRefreshKeys).toEqual([]);
	});
});
