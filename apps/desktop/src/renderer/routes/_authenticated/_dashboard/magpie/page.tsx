import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { TbFeather } from "react-icons/tb";
import { LocalServiceWebAppPage } from "renderer/components/WebAppShell/LocalServiceWebAppPage";

export const Route = createFileRoute("/_authenticated/_dashboard/magpie/")({
	component: MagpiePage,
});

function MagpiePage() {
	const navigate = useNavigate();
	return (
		<LocalServiceWebAppPage
			appId="magpie"
			title="Magpie"
			icon={TbFeather}
			offlineHint="请确认已安装 /Applications/magpie.app，或在 Magpie 设置中开启 Settings › Network and sharing › Browser access (local)。"
			onCloseRequest={() => void navigate({ to: "/workspaces" })}
		/>
	);
}
