import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { TbHistory } from "react-icons/tb";
import { LocalServiceWebAppPage } from "renderer/components/WebAppShell/LocalServiceWebAppPage";

export const Route = createFileRoute("/_authenticated/_dashboard/history/")({
	component: HistoryViewerPage,
});

function HistoryViewerPage() {
	const navigate = useNavigate();
	return (
		<LocalServiceWebAppPage
			appId="omnilogue"
			title="History Viewer"
			icon={TbHistory}
			offlineHint="请确认已通过 Homebrew 安装 cchv-server（brew install jhlee0409/tap/cchv-server）并监听 127.0.0.1:3727。"
			onCloseRequest={() => void navigate({ to: "/workspaces" })}
		/>
	);
}
