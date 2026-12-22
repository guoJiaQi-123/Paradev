import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { cn } from "@superset/ui/utils";
import {
	ArrowLeft,
	ArrowRight,
	ExternalLink,
	Home,
	Loader2,
	Play,
	RefreshCw,
} from "lucide-react";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { replayForwardedKey } from "renderer/hotkeys";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { electronTrpcClient } from "renderer/lib/trpc-client";
import { PageHeader } from "renderer/routes/_authenticated/_dashboard/components/PageHeader";
import { browserRuntimeRegistry } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/BrowserPane/browserRuntimeRegistry";
import type { WebAppIconComponent } from "./icons";

// Keep configuration with the parked guest; route-local refs disappear on navigation.
const configuredUrls = new WeakMap<HTMLElement, string>();

function redactLocalSecretQuery(rawUrl: string): string {
	try {
		const parsed = new URL(rawUrl);
		if (
			(parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") &&
			parsed.searchParams.has("k")
		) {
			parsed.searchParams.delete("k");
			return parsed.toString();
		}
		return rawUrl;
	} catch {
		return rawUrl;
	}
}

interface WebAppPageShellProps {
	/** Stable identifier in browserRuntimeRegistry so switching routes preserves the guest webview. */
	paneId: string;
	title: string;
	subtitle?: string;
	icon: WebAppIconComponent;
	/** Target URL to load in the embedded webview. Null while resolving or stopped. */
	url: string | null;
	/** Safe URL shown in header / opened externally (omits secret query params if any). */
	displayUrl?: string;
	isResolving?: boolean;
	isStarting?: boolean;
	offlineHint?: string;
	error?: string | null;
	onStartService?: () => void;
	onRetryResolve?: () => void;
	onOpenExternal?: () => void;
	onCloseRequest?: () => void;
	headerStartExtra?: ReactNode;
	headerActions?: ReactNode;
}

export function WebAppPageShell({
	paneId,
	title,
	subtitle,
	icon: Icon,
	url,
	displayUrl,
	isResolving = false,
	isStarting = false,
	offlineHint,
	error,
	onStartService,
	onRetryResolve,
	onOpenExternal,
	onCloseRequest,
	headerStartExtra,
	headerActions,
}: WebAppPageShellProps) {
	const onCloseRequestRef = useRef(onCloseRequest);
	const placeholderRef = useRef<HTMLDivElement | null>(null);
	const [overlayContainer, setOverlayContainer] = useState<HTMLElement | null>(
		null,
	);
	const [remountSeq, setRemountSeq] = useState(0);
	const openExternalMutation = electronTrpc.external.openUrl.useMutation();
	const openExternalRef = useRef(openExternalMutation.mutate);

	useEffect(() => {
		onCloseRequestRef.current = onCloseRequest;
	}, [onCloseRequest]);

	useEffect(() => {
		openExternalRef.current = openExternalMutation.mutate;
	}, [openExternalMutation.mutate]);

	const subscribeRuntimeState = useCallback(
		(onStoreChange: () => void) =>
			browserRuntimeRegistry.onStateChange(paneId, onStoreChange),
		[paneId],
	);
	const getRuntimeSnapshot = useCallback(
		() => browserRuntimeRegistry.getState(paneId),
		[paneId],
	);
	const runtimeState = useSyncExternalStore(
		subscribeRuntimeState,
		getRuntimeSnapshot,
	);

	const hasUrl = Boolean(url);

	useEffect(() => {
		const placeholder = placeholderRef.current;
		if (!placeholder || !url) {
			setOverlayContainer(null);
			return;
		}

		const previousOverlay = browserRuntimeRegistry.getOverlayContainer(paneId);
		const previousUrl = previousOverlay
			? configuredUrls.get(previousOverlay)
			: undefined;
		if (previousUrl !== undefined && previousUrl !== url) {
			browserRuntimeRegistry.destroy(paneId);
		}

		void remountSeq;
		browserRuntimeRegistry.attach(
			paneId,
			placeholder,
			url,
			"",
			() => {},
			() => {
				setRemountSeq((n) => n + 1);
			},
		);
		const overlay = browserRuntimeRegistry.getOverlayContainer(paneId);
		if (overlay) configuredUrls.set(overlay, url);
		setOverlayContainer(overlay);

		return () => {
			browserRuntimeRegistry.detach(paneId);
			setOverlayContainer(null);
		};
	}, [paneId, url, remountSeq]);

	// Subscribe to main-process BrowserManager events (Cmd+R local reload, Cmd+W close, forwarded chords, external popups).
	useEffect(() => {
		if (!hasUrl) return;
		const reloadSub = electronTrpcClient.browser.onReloadPane.subscribe(
			{ paneId },
			{
				onData: () => {
					browserRuntimeRegistry.reload(paneId);
				},
			},
		);
		const closeSub = electronTrpcClient.browser.onClosePane.subscribe(
			{ paneId },
			{
				onData: () => {
					onCloseRequestRef.current?.();
				},
			},
		);
		const keyForwardSub = electronTrpcClient.browser.onKeyForward.subscribe(
			{ paneId },
			{ onData: replayForwardedKey },
		);
		const newWindowSub = electronTrpcClient.browser.onNewWindow.subscribe(
			{ paneId },
			{
				onData: ({ url: popupUrl }: { url: string }) => {
					openExternalRef.current(redactLocalSecretQuery(popupUrl));
				},
			},
		);
		const contextMenuSub =
			electronTrpcClient.browser.onContextMenuAction.subscribe(
				{ paneId },
				{
					onData: ({
						action,
						url: target,
					}: {
						action: string;
						url: string;
					}) => {
						if (action === "open-in-split" && target) {
							openExternalRef.current(redactLocalSecretQuery(target));
						}
					},
				},
			);

		return () => {
			reloadSub.unsubscribe();
			closeSub.unsubscribe();
			keyForwardSub.unsubscribe();
			newWindowSub.unsubscribe();
			contextMenuSub.unsubscribe();
		};
	}, [paneId, hasUrl]);

	const handleReload = () => {
		if (hasUrl) {
			browserRuntimeRegistry.reload(paneId);
		} else {
			onRetryResolve?.();
		}
	};

	const handleHome = () => {
		if (url) {
			browserRuntimeRegistry.navigate(paneId, url);
		}
	};

	const handleBack = () => {
		browserRuntimeRegistry.goBack(paneId);
	};

	const handleForward = () => {
		browserRuntimeRegistry.goForward(paneId);
	};

	// Never expose secret query tokens (e.g. Magpie's ?k=...) when opening externally.
	const externalTarget = displayUrl ?? url;
	const loadErrorText = runtimeState.error
		? runtimeState.error.description ||
			`页面加载失败 (code ${runtimeState.error.code})`
		: null;
	const shownError = error ?? loadErrorText;

	return (
		<div className="flex h-full w-full flex-1 flex-col overflow-hidden">
			<PageHeader
				start={
					<div className="flex min-w-0 items-center gap-2">
						<Icon className="size-4 shrink-0 text-muted-foreground" />
						<span className="truncate font-medium text-foreground text-sm">
							{title}
						</span>
						{headerStartExtra}
						{(subtitle ?? displayUrl) && (
							<span className="truncate font-mono text-muted-foreground text-xs">
								· {subtitle ?? displayUrl}
							</span>
						)}
					</div>
				}
				end={
					<div className="flex items-center gap-1">
						{url && (
							<>
								<button
									type="button"
									aria-label="后退"
									disabled={!runtimeState.canGoBack}
									onClick={handleBack}
									title="后退"
									className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground disabled:opacity-35"
								>
									<ArrowLeft className="size-3.5" />
								</button>
								<button
									type="button"
									aria-label="前进"
									disabled={!runtimeState.canGoForward}
									onClick={handleForward}
									title="前进"
									className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground disabled:opacity-35"
								>
									<ArrowRight className="size-3.5" />
								</button>
								<button
									type="button"
									aria-label="回到首页"
									onClick={handleHome}
									title="回到首页"
									className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
								>
									<Home className="size-3.5" />
								</button>
								<button
									type="button"
									aria-label="刷新页面"
									onClick={handleReload}
									title="刷新页面"
									className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
								>
									<SpinningIcon
										icon={RefreshCw}
										className={cn(
											"size-3.5",
											runtimeState.isLoading && "animate-spin",
										)}
									/>
								</button>
							</>
						)}
						{url && externalTarget && (
							<button
								type="button"
								onClick={() => {
									if (onOpenExternal) {
										onOpenExternal();
									} else {
										openExternalMutation.mutate(
											redactLocalSecretQuery(externalTarget),
										);
									}
								}}
								title="在系统浏览器中打开"
								className="flex items-center gap-1 rounded-md border border-border/60 px-2 py-1 text-muted-foreground text-xs transition-colors hover:bg-fill-hover hover:text-foreground"
							>
								<ExternalLink className="size-3" />
								<span>浏览器打开</span>
							</button>
						)}
						{headerActions}
					</div>
				}
			/>

			<div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
				{isResolving || isStarting ? (
					<div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground text-sm">
						<SpinningIcon icon={Loader2} className="size-5 animate-spin" />
						<span>
							{isStarting
								? `正在启动 ${title} 本地服务...`
								: `正在连接 ${title}...`}
						</span>
					</div>
				) : !url ? (
					<div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
						<Icon className="size-8 text-muted-foreground/70" />
						<div className="space-y-1">
							<p className="font-medium text-foreground text-sm">
								{title} 本地网页服务未运行
							</p>
							<p className="max-w-md text-muted-foreground text-xs">
								{shownError ??
									offlineHint ??
									"点击下方按钮尝试启动本机服务，或检查对应服务端口。"}
							</p>
						</div>
						<div className="flex items-center gap-2">
							{onStartService && (
								<button
									type="button"
									onClick={onStartService}
									className="flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 font-medium text-background text-xs transition-opacity hover:opacity-90"
								>
									<Play className="size-3.5" />
									<span>启动服务</span>
								</button>
							)}
							{onRetryResolve && (
								<button
									type="button"
									onClick={onRetryResolve}
									className="flex items-center gap-1.5 rounded-md border border-border/60 px-3 py-1.5 text-muted-foreground text-xs transition-colors hover:bg-fill-hover hover:text-foreground"
								>
									<RefreshCw className="size-3.5" />
									<span>重试检测</span>
								</button>
							)}
						</div>
					</div>
				) : (
					<>
						<div ref={placeholderRef} className="h-full w-full flex-1" />
						{shownError &&
							overlayContainer &&
							createPortal(
								<div
									data-pointer-passthrough-target=""
									className="pointer-events-auto flex h-full w-full flex-col items-center justify-center gap-3 bg-background/95 px-6 text-center"
								>
									<p className="font-medium text-foreground text-sm">
										无法加载 {title}
									</p>
									<p className="max-w-md font-mono text-muted-foreground text-xs">
										{shownError}
									</p>
									<div className="flex items-center gap-2">
										{onStartService && (
											<button
												type="button"
												onClick={onStartService}
												className="flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 font-medium text-background text-xs transition-opacity hover:opacity-90"
											>
												<Play className="size-3.5" />
												<span>启动并重试</span>
											</button>
										)}
										<button
											type="button"
											onClick={handleReload}
											className="flex items-center gap-1.5 rounded-md border border-border/60 px-3 py-1.5 text-muted-foreground text-xs transition-colors hover:bg-fill-hover hover:text-foreground"
										>
											<RefreshCw className="size-3.5" />
											<span>刷新</span>
										</button>
									</div>
								</div>,
								overlayContainer,
							)}
					</>
				)}
			</div>
		</div>
	);
}
