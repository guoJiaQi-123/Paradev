import type { LocalWebAppId } from "lib/trpc/routers/local-web-apps";
import type { ReactNode } from "react";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { browserRuntimeRegistry } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/BrowserPane/browserRuntimeRegistry";
import type { WebAppIconComponent } from "./icons";
import { WebAppPageShell } from "./WebAppPageShell";

interface LocalServiceWebAppPageProps {
	appId: LocalWebAppId;
	title: string;
	icon: WebAppIconComponent;
	offlineHint: string;
	onCloseRequest?: () => void;
	headerStartExtra?: ReactNode;
	allowStartService?: boolean;
}

export function LocalServiceWebAppPage({
	appId,
	title,
	icon,
	offlineHint,
	onCloseRequest,
	headerStartExtra,
	allowStartService = true,
}: LocalServiceWebAppPageProps) {
	const paneId = `rail-webapp:${appId}`;
	const utils = electronTrpc.useUtils();
	const query = electronTrpc.localWebApps.resolve.useQuery(
		{ id: appId, autoStart: true },
		{
			staleTime: 60_000,
			refetchOnWindowFocus: false,
		},
	);

	const startMutation = electronTrpc.localWebApps.ensureRunning.useMutation({
		onSuccess: (next) => {
			utils.localWebApps.resolve.setData({ id: appId, autoStart: true }, next);
			if (next.running && browserRuntimeRegistry.getState(paneId).error) {
				browserRuntimeRegistry.reload(paneId);
			}
		},
	});

	const openExternal = electronTrpc.external.openUrl.useMutation();
	const openAuthExternal =
		electronTrpc.localWebApps.openExternalUrl.useMutation({
			onSuccess: ({ url: targetUrl }) => {
				openExternal.mutate(targetUrl);
			},
		});

	const status = query.data;
	const runningUrl = status?.running ? status.url : null;

	return (
		<WebAppPageShell
			paneId={paneId}
			title={title}
			icon={icon}
			url={runningUrl}
			displayUrl={status?.displayUrl}
			isResolving={query.isLoading && !status}
			isStarting={startMutation.isPending}
			offlineHint={offlineHint}
			error={
				startMutation.error?.message ??
				status?.error ??
				query.error?.message ??
				null
			}
			onStartService={
				allowStartService
					? () => startMutation.mutate({ id: appId })
					: undefined
			}
			onRetryResolve={() => {
				startMutation.reset();
				void query.refetch();
			}}
			onOpenExternal={() => openAuthExternal.mutate({ id: appId })}
			onCloseRequest={onCloseRequest}
			headerStartExtra={headerStartExtra}
		/>
	);
}
