import { electronTrpc } from "renderer/lib/electron-trpc";
import { useResourceQuotaStore } from "renderer/stores/resource-quota";
import {
	ALLOWED_QUOTA_SOURCES,
	type AllowedQuotaSource,
} from "shared/quota-sources";

const ALLOWED_SET = new Set<string>(ALLOWED_QUOTA_SOURCES);

export function useResourceQuotaData(refetchIntervalMs = 30_000) {
	const utils = electronTrpc.useUtils();
	const activeRefreshKeys = useResourceQuotaStore((s) => s.activeRefreshKeys);
	const beginRefreshKey = useResourceQuotaStore((s) => s.beginRefreshKey);
	const endRefreshKey = useResourceQuotaStore((s) => s.endRefreshKey);

	const query = electronTrpc.resourceQuota.getSnapshot.useQuery(undefined, {
		refetchInterval: refetchIntervalMs,
		refetchIntervalInBackground: false,
		staleTime: 10_000,
	});

	const refreshMutation = electronTrpc.resourceQuota.refresh.useMutation({
		onSuccess: (next) => {
			utils.resourceQuota.getSnapshot.setData(undefined, next);
		},
		onSettled: (_data, _error, variables) => {
			endRefreshKey(variables?.source ?? "__all__");
		},
	});

	const refreshAll = () => {
		beginRefreshKey("__all__");
		refreshMutation.mutate(undefined);
	};

	const refreshOne = (source: string) => {
		if (!ALLOWED_SET.has(source)) return;
		beginRefreshKey(source);
		refreshMutation.mutate({ source: source as AllowedQuotaSource });
	};

	const isRefreshingAll = activeRefreshKeys.includes("__all__");
	const isRefreshingAny = activeRefreshKeys.length > 0;
	const refreshingSources = activeRefreshKeys.filter((k) => k !== "__all__");

	return {
		data: query.data,
		resources: query.data?.resources ?? [],
		isLoading: query.isLoading,
		collectorAvailable: query.data?.collectorAvailable ?? false,
		backgroundCollectorActive: query.data?.backgroundCollectorActive ?? false,
		error: query.data?.error ?? null,
		isRefreshingAll,
		isRefreshingAny,
		refreshingSource: refreshingSources[0] ?? null,
		refreshingSources,
		refreshAll,
		refreshOne,
	};
}
