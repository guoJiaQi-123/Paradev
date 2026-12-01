import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuTrigger,
} from "@superset/ui/context-menu";
import { useNavigate } from "@tanstack/react-router";
import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { TbWorld } from "react-icons/tb";
import { CustomWebAppDialog } from "renderer/components/WebAppShell/CustomWebAppDialog";
import { WEB_APP_ICON_MAP } from "renderer/components/WebAppShell/icons";
import { useMatchRoute } from "renderer/hooks/useMatchRoute";
import { RailButton } from "renderer/routes/_authenticated/_dashboard/components/RailButton";
import { browserRuntimeRegistry } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/BrowserPane/browserRuntimeRegistry";
import { type CustomWebApp, useWebAppsStore } from "renderer/stores/web-apps";

export function CustomWebAppRailButtons() {
	const customApps = useWebAppsStore((s) => s.customApps);
	const removeApp = useWebAppsStore((s) => s.removeApp);
	const navigate = useNavigate();
	const matchRoute = useMatchRoute();
	const [editingApp, setEditingApp] = useState<CustomWebApp | null>(null);

	if (customApps.length === 0) return null;

	const currentMatch = matchRoute({ to: "/web-app/$appId", fuzzy: true });
	const activeAppId = currentMatch !== false ? currentMatch.appId : null;

	return (
		<>
			{customApps.map((app) => {
				const Icon = WEB_APP_ICON_MAP[app.icon] ?? TbWorld;
				const isActive = activeAppId === app.id;
				return (
					<ContextMenu key={app.id}>
						<ContextMenuTrigger asChild>
							<div>
								<RailButton
									label={app.label}
									icon={Icon}
									isActive={isActive}
									onClick={() =>
										void navigate({
											to: "/web-app/$appId",
											params: { appId: app.id },
										})
									}
								/>
							</div>
						</ContextMenuTrigger>
						<ContextMenuContent>
							<ContextMenuItem onSelect={() => setEditingApp(app)}>
								<Pencil className="size-4" />
								编辑网页
							</ContextMenuItem>
							<ContextMenuItem
								onSelect={() => {
									browserRuntimeRegistry.destroy(`rail-webapp:${app.id}`);
									removeApp(app.id);
									if (isActive) {
										void navigate({ to: "/workspaces", replace: true });
									}
								}}
								className="text-destructive focus:text-destructive"
							>
								<Trash2 className="size-4" />
								从侧边栏移除
							</ContextMenuItem>
						</ContextMenuContent>
					</ContextMenu>
				);
			})}
			<CustomWebAppDialog
				open={editingApp !== null}
				onOpenChange={(open) => {
					if (!open) setEditingApp(null);
				}}
				editingApp={editingApp}
				onDeleted={(deletedId) => {
					if (activeAppId === deletedId) {
						void navigate({ to: "/workspaces", replace: true });
					}
				}}
			/>
		</>
	);
}
