import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@superset/ui/dialog";
import { cn } from "@superset/ui/utils";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { browserRuntimeRegistry } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/BrowserPane/browserRuntimeRegistry";
import {
	type CustomWebApp,
	MAX_CUSTOM_WEB_APPS,
	MAX_WEB_APP_LABEL_LENGTH,
	normalizeWebAppUrl,
	useWebAppsStore,
	type WebAppIconKey,
} from "renderer/stores/web-apps";
import { WEB_APP_ICON_OPTIONS } from "./icons";

interface CustomWebAppDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	editingApp?: CustomWebApp | null;
	onSaved?: (appId: string) => void;
	onDeleted?: (appId: string) => void;
}

export function CustomWebAppDialog({
	open,
	onOpenChange,
	editingApp = null,
	onSaved,
	onDeleted,
}: CustomWebAppDialogProps) {
	const customAppsCount = useWebAppsStore((s) => s.customApps.length);
	const addApp = useWebAppsStore((s) => s.addApp);
	const updateApp = useWebAppsStore((s) => s.updateApp);
	const removeApp = useWebAppsStore((s) => s.removeApp);

	const [label, setLabel] = useState("");
	const [url, setUrl] = useState("");
	const [icon, setIcon] = useState<WebAppIconKey>("globe");
	const [formError, setFormError] = useState<string | null>(null);

	useEffect(() => {
		if (!open) return;
		if (editingApp) {
			setLabel(editingApp.label);
			setUrl(editingApp.url);
			setIcon(editingApp.icon);
		} else {
			setLabel("");
			setUrl("");
			setIcon("globe");
		}
		setFormError(null);
	}, [open, editingApp]);

	const handleSubmit = (event: React.FormEvent) => {
		event.preventDefault();
		const cleanLabel = label.trim();
		const normalized = normalizeWebAppUrl(url);
		if (!cleanLabel) {
			setFormError("请输入侧边栏显示名称");
			return;
		}
		if (!normalized) {
			setFormError("请输入有效的 http:// 或 https:// 地址");
			return;
		}

		if (editingApp) {
			updateApp(editingApp.id, { label: cleanLabel, url: normalized, icon });
			onOpenChange(false);
			onSaved?.(editingApp.id);
		} else {
			if (customAppsCount >= MAX_CUSTOM_WEB_APPS) {
				setFormError(`最多添加 ${MAX_CUSTOM_WEB_APPS} 个自定义网页`);
				return;
			}
			const created = addApp({ label: cleanLabel, url: normalized, icon });
			if (created) {
				onOpenChange(false);
				onSaved?.(created.id);
			}
		}
	};

	const handleDelete = () => {
		if (!editingApp) return;
		const targetId = editingApp.id;
		browserRuntimeRegistry.destroy(`rail-webapp:${targetId}`);
		removeApp(targetId);
		onOpenChange(false);
		onDeleted?.(targetId);
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[440px]">
				<DialogHeader>
					<DialogTitle>
						{editingApp ? "编辑左侧栏网页" : "添加自定义左侧栏网页"}
					</DialogTitle>
					<DialogDescription>
						将任意本机服务或常用网页固定到左侧导航栏，一键切页访问。
					</DialogDescription>
				</DialogHeader>

				<form onSubmit={handleSubmit} className="space-y-4 pt-1">
					<div className="space-y-1.5">
						<label
							htmlFor="custom-webapp-label"
							className="block font-medium text-foreground text-xs"
						>
							名称
						</label>
						<input
							id="custom-webapp-label"
							type="text"
							maxLength={MAX_WEB_APP_LABEL_LENGTH}
							value={label}
							onChange={(e) => {
								setLabel(e.target.value);
								setFormError(null);
							}}
							placeholder="例如：监控大盘 / 本地文档"
							className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-foreground text-sm outline-none focus:border-foreground/50"
						/>
					</div>

					<div className="space-y-1.5">
						<label
							htmlFor="custom-webapp-url"
							className="block font-medium text-foreground text-xs"
						>
							网页地址
						</label>
						<input
							id="custom-webapp-url"
							type="text"
							value={url}
							onChange={(e) => {
								setUrl(e.target.value);
								setFormError(null);
							}}
							placeholder="http://127.0.0.1:8080"
							className="w-full rounded-md border border-border bg-background px-3 py-1.5 font-mono text-foreground text-xs outline-none focus:border-foreground/50"
						/>
					</div>

					<div className="space-y-1.5">
						<span className="block font-medium text-foreground text-xs">
							图标
						</span>
						<div className="grid grid-cols-4 gap-1.5">
							{WEB_APP_ICON_OPTIONS.map((opt) => {
								const Icon = opt.icon;
								const selected = icon === opt.key;
								return (
									<button
										key={opt.key}
										type="button"
										onClick={() => setIcon(opt.key)}
										className={cn(
											"flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs transition-colors",
											selected
												? "border-foreground bg-fill-selected text-foreground"
												: "border-border/60 text-muted-foreground hover:bg-fill-hover hover:text-foreground",
										)}
									>
										<Icon className="size-3.5 shrink-0" />
										<span className="truncate">{opt.label}</span>
									</button>
								);
							})}
						</div>
					</div>

					{formError && <p className="text-destructive text-xs">{formError}</p>}

					<div className="flex items-center justify-between pt-2">
						{editingApp ? (
							<button
								type="button"
								onClick={handleDelete}
								className="flex items-center gap-1 rounded-md border border-destructive/40 px-2.5 py-1.5 text-destructive text-xs transition-colors hover:bg-destructive/10"
							>
								<Trash2 className="size-3.5" />
								<span>移除</span>
							</button>
						) : (
							<div />
						)}
						<div className="flex items-center gap-2">
							<button
								type="button"
								onClick={() => onOpenChange(false)}
								className="rounded-md border border-border/60 px-3 py-1.5 text-muted-foreground text-xs transition-colors hover:bg-fill-hover hover:text-foreground"
							>
								取消
							</button>
							<button
								type="submit"
								className="flex items-center gap-1 rounded-md bg-foreground px-3 py-1.5 font-medium text-background text-xs transition-opacity hover:opacity-90"
							>
								{!editingApp && <Plus className="size-3.5" />}
								<span>{editingApp ? "保存修改" : "添加到侧边栏"}</span>
							</button>
						</div>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}
