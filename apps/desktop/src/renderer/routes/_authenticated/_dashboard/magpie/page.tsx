import { cn } from "@superset/ui/utils";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { TbFeather } from "react-icons/tb";
import { LocalServiceWebAppPage } from "renderer/components/WebAppShell/LocalServiceWebAppPage";
import { env } from "renderer/env.renderer";

export const Route = createFileRoute("/_authenticated/_dashboard/magpie/")({
	component: MagpiePage,
});

type MagpieTarget = "devbox" | "local";

const STORAGE_KEY = "superset-magpie-target";

function isRemoteBrainApi(): boolean {
	try {
		const host = new URL(env.NEXT_PUBLIC_API_URL).hostname;
		return host !== "localhost" && host !== "127.0.0.1";
	} catch {
		return false;
	}
}

function readInitialTarget(): MagpieTarget {
	try {
		const stored = window.localStorage.getItem(STORAGE_KEY);
		if (stored === "devbox" || stored === "local") return stored;
	} catch {
		// ignore storage errors
	}
	return isRemoteBrainApi() ? "devbox" : "local";
}

function MagpiePage() {
	const navigate = useNavigate();
	const [target, setTarget] = useState<MagpieTarget>(readInitialTarget);

	const selectTarget = (next: MagpieTarget) => {
		setTarget(next);
		try {
			window.localStorage.setItem(STORAGE_KEY, next);
		} catch {
			// ignore storage errors
		}
	};

	const switcher = (
		<div className="inline-flex shrink-0 items-center rounded-md border border-border/60 bg-muted/40 p-0.5 text-xs">
			<button
				type="button"
				onClick={() => selectTarget("devbox")}
				className={cn(
					"rounded px-2 py-0.5 font-medium transition-colors",
					target === "devbox"
						? "bg-background text-foreground shadow-xs"
						: "text-muted-foreground hover:text-foreground",
				)}
			>
				Devbox
			</button>
			<button
				type="button"
				onClick={() => selectTarget("local")}
				className={cn(
					"rounded px-2 py-0.5 font-medium transition-colors",
					target === "local"
						? "bg-background text-foreground shadow-xs"
						: "text-muted-foreground hover:text-foreground",
				)}
			>
				Mac 本机
			</button>
		</div>
	);

	if (target === "devbox") {
		return (
			<LocalServiceWebAppPage
				key="magpie-devbox"
				appId="magpie-devbox"
				title="Magpie"
				icon={TbFeather}
				offlineHint="请确认 Devbox 容器内 magpie web 正在监听 0.0.0.0:3426 且本机网络可访问。"
				onCloseRequest={() => void navigate({ to: "/workspaces" })}
				headerStartExtra={switcher}
				allowStartService={false}
			/>
		);
	}

	return (
		<LocalServiceWebAppPage
			key="magpie-local"
			appId="magpie"
			title="Magpie"
			icon={TbFeather}
			offlineHint="请确认已安装 /Applications/magpie.app，或在 Magpie 设置中开启 Settings › Network and sharing › Browser access (local)。"
			onCloseRequest={() => void navigate({ to: "/workspaces" })}
			headerStartExtra={switcher}
		/>
	);
}
