import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { TbWorld } from "react-icons/tb";
import { CustomWebAppDialog } from "renderer/components/WebAppShell/CustomWebAppDialog";
import { WEB_APP_ICON_MAP } from "renderer/components/WebAppShell/icons";
import { WebAppPageShell } from "renderer/components/WebAppShell/WebAppPageShell";
import { browserRuntimeRegistry } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/BrowserPane/browserRuntimeRegistry";
import { useWebAppsStore } from "renderer/stores/web-apps";

export const Route = createFileRoute(
	"/_authenticated/_dashboard/web-app/$appId/",
)({
	component: CustomWebAppPage,
});

function CustomWebAppPage() {
	const { appId } = Route.useParams();
	const navigate = useNavigate();
	const app = useWebAppsStore((s) =>
		s.customApps.find((item) => item.id === appId),
	);
	const removeApp = useWebAppsStore((s) => s.removeApp);
	const [editOpen, setEditOpen] = useState(false);

	if (!app) {
		return (
			<div className="flex h-full w-full flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
				<TbWorld className="size-8 text-muted-foreground/60" />
				<p className="text-muted-foreground text-sm">
					找不到该自定义侧边栏网页，可能已被移除。
				</p>
				<button
					type="button"
					onClick={() => void navigate({ to: "/workspaces", replace: true })}
					className="rounded-md border border-border/60 px-3 py-1.5 text-muted-foreground text-xs transition-colors hover:bg-fill-hover hover:text-foreground"
				>
					返回 Workspaces
				</button>
			</div>
		);
	}

	const Icon = WEB_APP_ICON_MAP[app.icon] ?? TbWorld;
	const paneId = `rail-webapp:${app.id}`;

	return (
		<>
			<WebAppPageShell
				paneId={paneId}
				title={app.label}
				icon={Icon}
				url={app.url}
				displayUrl={app.url}
				onCloseRequest={() => void navigate({ to: "/workspaces" })}
				headerActions={
					<>
						<button
							type="button"
							onClick={() => setEditOpen(true)}
							title="编辑名称、地址或图标"
							className="flex items-center gap-1 rounded-md border border-border/60 px-2 py-1 text-muted-foreground text-xs transition-colors hover:bg-fill-hover hover:text-foreground"
						>
							<Pencil className="size-3" />
							<span>编辑</span>
						</button>
						<button
							type="button"
							aria-label="从左侧栏移除"
							onClick={() => {
								browserRuntimeRegistry.destroy(paneId);
								removeApp(app.id);
								void navigate({ to: "/workspaces", replace: true });
							}}
							title="从左侧栏移除"
							className="flex items-center gap-1 rounded-md border border-border/60 px-2 py-1 text-muted-foreground text-xs transition-colors hover:border-destructive/50 hover:text-destructive"
						>
							<Trash2 className="size-3" />
						</button>
					</>
				}
			/>
			<CustomWebAppDialog
				open={editOpen}
				onOpenChange={setEditOpen}
				editingApp={app}
				onDeleted={() => void navigate({ to: "/workspaces", replace: true })}
			/>
		</>
	);
}
