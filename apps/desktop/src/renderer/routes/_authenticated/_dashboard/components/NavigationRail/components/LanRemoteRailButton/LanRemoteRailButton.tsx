import { QrCodeSvg } from "@superset/ui/app-store-qr";
import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { Popover, PopoverContent, PopoverTrigger } from "@superset/ui/popover";
import { Switch } from "@superset/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@superset/ui/tooltip";
import { cn } from "@superset/ui/utils";
import { Check, Copy, RefreshCw, Smartphone } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { electronTrpc } from "renderer/lib/electron-trpc";
import {
	RAIL_ICON_CLASS,
	RAIL_ICON_STROKE_WIDTH,
	railButtonClass,
} from "renderer/routes/_authenticated/_dashboard/components/RailButton";

export function LanRemoteRailButton() {
	const [open, setOpen] = useState(false);
	const [selectedIp, setSelectedIp] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		return () => {
			if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
		};
	}, []);

	const utils = electronTrpc.useUtils();
	const { data: status } = electronTrpc.lanRemote.getStatus.useQuery(
		undefined,
		{
			refetchInterval: open ? 3_000 : 15_000,
		},
	);

	const startMutation = electronTrpc.lanRemote.start.useMutation({
		onSuccess: (next) => utils.lanRemote.getStatus.setData(undefined, next),
	});
	const stopMutation = electronTrpc.lanRemote.stop.useMutation({
		onSuccess: (next) => utils.lanRemote.getStatus.setData(undefined, next),
	});
	const rotateMutation = electronTrpc.lanRemote.rotateToken.useMutation({
		onSuccess: (next) => utils.lanRemote.getStatus.setData(undefined, next),
	});

	const addresses = status?.addresses ?? [];
	useEffect(() => {
		if (!selectedIp && addresses[0]) {
			setSelectedIp(addresses[0].ip);
		} else if (
			selectedIp &&
			addresses.length > 0 &&
			!addresses.some((a) => a.ip === selectedIp)
		) {
			setSelectedIp(addresses[0]?.ip ?? null);
		}
	}, [addresses, selectedIp]);

	const activeAddr =
		addresses.find((a) => a.ip === selectedIp) ?? addresses[0] ?? null;
	const isRunning = status?.running ?? false;
	const busy = startMutation.isPending || stopMutation.isPending;

	const handleToggle = (next: boolean) => {
		if (next) startMutation.mutate(undefined);
		else stopMutation.mutate();
	};

	const handleCopy = async () => {
		if (!activeAddr) return;
		try {
			await navigator.clipboard.writeText(activeAddr.pairUrl);
			setCopied(true);
			if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
			copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
		} catch {}
	};

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<Tooltip delayDuration={300}>
				<TooltipTrigger asChild>
					<PopoverTrigger asChild>
						<button
							type="button"
							aria-label="手机远程连接 (局域网)"
							className={railButtonClass(open)}
						>
							<Smartphone
								className={RAIL_ICON_CLASS}
								strokeWidth={RAIL_ICON_STROKE_WIDTH}
							/>
							{isRunning && (
								<span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-emerald-500" />
							)}
						</button>
					</PopoverTrigger>
				</TooltipTrigger>
				<TooltipContent side="right">
					手机远程连接{isRunning ? " (运行中)" : ""}
				</TooltipContent>
			</Tooltip>

			<PopoverContent
				side="right"
				align="end"
				sideOffset={8}
				className="w-[340px] p-0"
			>
				<div className="flex items-center justify-between border-border border-b px-3 py-2.5">
					<div className="flex items-center gap-2">
						<Smartphone className="size-3.5 text-muted-foreground" />
						<span className="font-medium text-foreground text-xs">
							手机局域网远程控制
						</span>
					</div>
					<div className="flex items-center gap-2">
						<span className="text-[11px] text-muted-foreground">
							{isRunning ? "已开启" : "已关闭"}
						</span>
						<Switch
							checked={isRunning}
							disabled={busy}
							onCheckedChange={handleToggle}
						/>
					</div>
				</div>

				<div className="space-y-3 p-3">
					{status?.error && (
						<p className="rounded-md bg-red-500/10 px-2.5 py-1.5 text-red-700 dark:text-red-400 text-xs">
							{status.error}
						</p>
					)}

					{!isRunning ? (
						<div className="space-y-2 py-2 text-muted-foreground text-xs">
							<p>
								开启后会在本机启动局域网网关，自动将本机注册到本地中继服务，并提供完整的手机网页控制界面（同源代理接口与实时连接）。
							</p>
							<p className="text-[11px]">
								手机连接同一无线网络或内网扫码即可自动登录使用，不依赖任何第三方穿透工具。
							</p>
						</div>
					) : activeAddr ? (
						<>
							<div className="flex flex-col items-center gap-2 rounded-lg border border-border/60 bg-background/60 p-3">
								<QrCodeSvg
									value={activeAddr.pairUrl}
									className="size-[180px] overflow-hidden rounded-md"
									label="扫描二维码用手机连接本机"
								/>
								<p className="text-center text-[11px] text-muted-foreground">
									用手机相机或系统浏览器扫码即可自动配对登录
								</p>
							</div>

							{addresses.length > 1 && (
								<div className="space-y-1">
									<div className="text-[11px] text-muted-foreground">
										网卡地址（跨网选内网隧道，同无线网选局域网）
									</div>
									<div className="flex flex-wrap gap-1.5">
										{addresses.map((addr) => {
											const kindTag = addr.interfaceName.startsWith("utun")
												? "内网隧道"
												: addr.interfaceName.startsWith("en")
													? "局域网"
													: addr.interfaceName;
											return (
												<button
													key={addr.ip}
													type="button"
													onClick={() => setSelectedIp(addr.ip)}
													className={cn(
														"rounded border px-2 py-0.5 font-mono text-[11px] transition-colors",
														addr.ip === activeAddr.ip
															? "border-primary/60 bg-primary/15 text-foreground"
															: "border-border/60 bg-muted/40 text-muted-foreground hover:text-foreground",
													)}
												>
													{kindTag} · {addr.ip}
												</button>
											);
										})}
									</div>
								</div>
							)}

							<div className="flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/30 px-2 py-1.5">
								<code className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground">
									{activeAddr.url}
								</code>
								<button
									type="button"
									onClick={handleCopy}
									className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-fill-hover hover:text-foreground"
								>
									{copied ? (
										<>
											<Check className="size-3 text-emerald-700 dark:text-emerald-400" />
											<span>已复制</span>
										</>
									) : (
										<>
											<Copy className="size-3" />
											<span>复制配对链接</span>
										</>
									)}
								</button>
							</div>

							<div className="flex items-center justify-between text-[11px] text-muted-foreground">
								<span>
									端口{" "}
									<strong className="font-mono text-foreground">
										{status?.port}
									</strong>
									{" · "}
									在线流{" "}
									<strong className="text-foreground">
										{status?.connectedClients ?? 0}
									</strong>
								</span>
								<button
									type="button"
									disabled={rotateMutation.isPending}
									onClick={() => rotateMutation.mutate()}
									className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-fill-hover hover:text-foreground"
								>
									<SpinningIcon
										icon={RefreshCw}
										className={cn(
											"size-3",
											rotateMutation.isPending && "animate-spin",
										)}
									/>
									<span>重置口令</span>
								</button>
							</div>
						</>
					) : (
						<p className="py-3 text-center text-muted-foreground text-xs">
							未检测到可用的局域网地址
						</p>
					)}
				</div>
			</PopoverContent>
		</Popover>
	);
}
