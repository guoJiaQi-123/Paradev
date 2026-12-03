import { Button } from "@superset/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@superset/ui/dialog";
import { Input } from "@superset/ui/input";
import { Label } from "@superset/ui/label";
import { ScrollArea } from "@superset/ui/scroll-area";
import { toast } from "@superset/ui/sonner";
import { cn } from "@superset/ui/utils";
import { useEffect, useMemo, useState } from "react";
import {
	LuBookOpen,
	LuExternalLink,
	LuFileCode,
	LuFolderPlus,
	LuLink,
	LuLoaderCircle,
	LuLogIn,
	LuMaximize2,
	LuMinimize2,
	LuRefreshCw,
	LuSearch,
	LuShare2,
	LuSparkles,
	LuUpload,
} from "react-icons/lu";
import { useOpenNewWorkspace } from "renderer/hooks/useOpenNewWorkspace";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { useNewWorkspaceDraftStore } from "renderer/stores/new-workspace-draft";

const APP_BASE_URL = "https://bytedance.feishuapp.com/app/app_17ht39p2fw7";

function formatBytes(bytes: number): string {
	if (!bytes || bytes <= 0) return "0 B";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatShortDate(iso: string): string {
	if (!iso) return "";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso;
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ProjectDocsPage() {
	const openNewWorkspace = useOpenNewWorkspace();
	const [selectedSpace, setSelectedSpace] = useState<string>("__all__");
	const [searchInput, setSearchInput] = useState("");
	const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
	const [fullscreenPreview, setFullscreenPreview] = useState(false);

	// Modals
	const [createSpaceOpen, setCreateSpaceOpen] = useState(false);
	const [newSpaceName, setNewSpaceName] = useState("");
	const [newSpaceDesc, setNewSpaceDesc] = useState("");

	const [uploadOpen, setUploadOpen] = useState(false);
	const [uploadSpace, setUploadSpace] = useState("");
	const [uploadFilePath, setUploadFilePath] = useState("");
	const [uploadTitle, setUploadTitle] = useState("");

	const utils = electronTrpc.useUtils();

	const spacesQuery = electronTrpc.projectDocs.listSpaces.useQuery(undefined, {
		staleTime: 60_000,
		refetchOnWindowFocus: false,
	});

	const docsQuery = electronTrpc.projectDocs.listDocs.useQuery(
		{
			space: selectedSpace === "__all__" ? undefined : selectedSpace,
		},
		{
			staleTime: 60_000,
			refetchOnWindowFocus: false,
		},
	);

	const spaces = spacesQuery.data?.spaces ?? [];
	const allDocs = docsQuery.data?.documents ?? [];

	const filteredDocs = useMemo(() => {
		const q = searchInput.trim().toLowerCase();
		if (!q) return allDocs;
		return allDocs.filter(
			(doc) =>
				doc.name.toLowerCase().includes(q) ||
				doc.projectName.toLowerCase().includes(q),
		);
	}, [allDocs, searchInput]);

	const selectedDoc = useMemo(
		() => allDocs.find((d) => d.id === selectedDocId) ?? null,
		[allDocs, selectedDocId],
	);

	// Auto-select first doc when list loads and nothing is selected
	useEffect(() => {
		if (!selectedDocId && filteredDocs.length > 0) {
			setSelectedDocId(filteredDocs[0]?.id ?? null);
		}
	}, [selectedDocId, filteredDocs]);

	const readDocQuery = electronTrpc.projectDocs.readDoc.useQuery(
		{
			documentId: selectedDocId ?? "",
			updatedAt: selectedDoc?.updatedAt,
		},
		{
			enabled: Boolean(selectedDocId),
			staleTime: 5 * 60_000,
			refetchOnWindowFocus: false,
		},
	);

	const createShareMutation =
		electronTrpc.projectDocs.createShare.useMutation();
	const ensureSpaceMutation =
		electronTrpc.projectDocs.ensureSpace.useMutation();
	const pickHtmlFileMutation =
		electronTrpc.projectDocs.pickHtmlFile.useMutation();
	const uploadFileMutation = electronTrpc.projectDocs.uploadFile.useMutation();
	const loginMutation = electronTrpc.projectDocs.login.useMutation();
	const openExternalMutation =
		electronTrpc.projectDocs.openExternal.useMutation();

	const handleRefreshAll = async () => {
		try {
			await Promise.all([
				utils.projectDocs.listSpaces.fetch({ forceRefresh: true }),
				utils.projectDocs.listDocs.fetch({
					space: selectedSpace === "__all__" ? undefined : selectedSpace,
					forceRefresh: true,
				}),
			]);
			await Promise.all([
				utils.projectDocs.listSpaces.invalidate(),
				utils.projectDocs.listDocs.invalidate(),
			]);
			if (selectedDocId) {
				await utils.projectDocs.readDoc.fetch({
					documentId: selectedDocId,
					forceRefresh: true,
				});
				await utils.projectDocs.readDoc.invalidate({
					documentId: selectedDocId,
				});
			}
			toast.success("已刷新项目文档台");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "刷新失败");
		}
	};

	const handleCopyShare = async () => {
		if (!selectedDoc) return;
		try {
			const res = await createShareMutation.mutateAsync({
				documentId: selectedDoc.id,
			});
			await navigator.clipboard.writeText(res.url);
			toast.success("已生成并复制分享链接", { description: res.url });
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "生成分享链接失败");
		}
	};

	const handleCopyPreviewUrl = async () => {
		const url =
			selectedDoc?.previewUrl ??
			readDocQuery.data?.document?.previewUrl ??
			(selectedDoc ? `${APP_BASE_URL}/view/${selectedDoc.id}` : "");
		if (!url) return;
		await navigator.clipboard.writeText(url);
		toast.success("已复制预览链接", { description: url });
	};

	const handleSendToAgent = () => {
		if (!selectedDoc) return;
		const previewUrl =
			selectedDoc.previewUrl ?? `${APP_BASE_URL}/view/${selectedDoc.id}`;
		const prompt = [
			`请使用 project-html-docs skill 下载并修改以下项目文档台 HTML 报告：`,
			`- 所属项目空间：${selectedDoc.projectName}`,
			`- 文档标题：${selectedDoc.name}`,
			`- 文档 ID：${selectedDoc.id}`,
			`- 预览链接：${previewUrl}`,
			``,
			`请先用 project_docs_cli.py download "${selectedDoc.id}" 下载 HTML 原文到本地查看，改完后通过 check 校验并重新上传回「${selectedDoc.projectName}」空间。`,
			`修改要求：`,
		].join("\n");
		const draftStore = useNewWorkspaceDraftStore.getState();
		draftStore.resetDraft();
		draftStore.updateDraft({
			promptDraft: [{ type: "text", text: prompt }],
		});
		openNewWorkspace();
	};

	const handleCreateSpace = async () => {
		const name = newSpaceName.trim();
		if (!name) return;
		try {
			await ensureSpaceMutation.mutateAsync({
				name,
				description: newSpaceDesc.trim() || undefined,
			});
			await utils.projectDocs.listSpaces.invalidate();
			setSelectedSpace(name);
			setNewSpaceName("");
			setNewSpaceDesc("");
			setCreateSpaceOpen(false);
			toast.success(`项目空间「${name}」已就绪`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "创建空间失败");
		}
	};

	const handlePickHtml = async () => {
		const picked = await pickHtmlFileMutation.mutateAsync();
		if (!picked.canceled && picked.path) {
			setUploadFilePath(picked.path);
			if (!uploadTitle.trim()) {
				const base = picked.path.split(/[\\/]/).pop() ?? "";
				setUploadTitle(base.replace(/\.html?$/i, ""));
			}
		}
	};

	const handleUploadFile = async () => {
		const space = uploadSpace.trim();
		const filePath = uploadFilePath.trim();
		if (!space || !filePath) return;
		try {
			const res = await uploadFileMutation.mutateAsync({
				space,
				filePath,
				title: uploadTitle.trim() || undefined,
			});
			await Promise.all([
				utils.projectDocs.listSpaces.invalidate(),
				utils.projectDocs.listDocs.invalidate(),
			]);
			if (res.documentId) {
				setSelectedSpace(space);
				setSelectedDocId(res.documentId);
			}
			setUploadOpen(false);
			setUploadFilePath("");
			setUploadTitle("");
			const checkSummary =
				res.check && !res.check.passed
					? `（注意：check 发现 ${res.check.errors} 个 error）`
					: "";
			toast.success(`已上传「${res.name || uploadTitle}」${checkSummary}`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "上传失败");
		}
	};

	const handleLogin = async () => {
		try {
			toast.info("正在拉起飞书 OAuth 登录，请在浏览器中完成授权…");
			await loginMutation.mutateAsync();
			await Promise.all([
				utils.projectDocs.listSpaces.invalidate(),
				utils.projectDocs.listDocs.invalidate(),
			]);
			toast.success("飞书登录成功");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "登录失败");
		}
	};

	const topError = spacesQuery.data?.error || docsQuery.data?.error;
	const isLoadingLists = spacesQuery.isLoading || docsQuery.isLoading;

	return (
		<div className="flex h-full min-h-0 flex-1 overflow-hidden bg-background text-foreground">
			{/* Left column: Spaces & Document list */}
			{!fullscreenPreview && (
				<aside className="flex w-[320px] shrink-0 flex-col border-r border-border bg-card/30">
					{/* Top Header */}
					<div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
						<div className="flex min-w-0 items-center gap-2">
							<LuBookOpen className="size-4 shrink-0 text-highlight" />
							<span className="truncate font-medium text-sm">项目文档台</span>
						</div>
						<div className="flex items-center gap-0.5">
							<Button
								type="button"
								variant="ghost"
								size="icon"
								className="size-7"
								title="上传本地 HTML"
								onClick={() => {
									setUploadSpace(
										selectedSpace === "__all__"
											? (spaces[0]?.name ?? "")
											: selectedSpace,
									);
									setUploadOpen(true);
								}}
							>
								<LuUpload className="size-3.5" />
							</Button>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								className="size-7"
								title="新建项目空间"
								onClick={() => setCreateSpaceOpen(true)}
							>
								<LuFolderPlus className="size-3.5" />
							</Button>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								className="size-7"
								title="刷新列表"
								disabled={spacesQuery.isFetching || docsQuery.isFetching}
								onClick={() => void handleRefreshAll()}
							>
								<LuRefreshCw
									className={cn(
										"size-3.5",
										(spacesQuery.isFetching || docsQuery.isFetching) &&
											"animate-spin",
									)}
								/>
							</Button>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								className="size-7"
								title="在浏览器打开妙搭原站"
								onClick={() =>
									void openExternalMutation.mutateAsync({ url: APP_BASE_URL })
								}
							>
								<LuExternalLink className="size-3.5" />
							</Button>
						</div>
					</div>

					{/* Search & Space pills */}
					<div className="flex flex-col gap-2 border-b border-border px-3 py-2.5">
						<div className="relative">
							<LuSearch className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
							<Input
								value={searchInput}
								onChange={(e) => setSearchInput(e.target.value)}
								placeholder="搜索文档或空间…"
								className="h-8 pl-8 text-xs"
							/>
						</div>
						<div className="flex flex-wrap gap-1">
							<button
								type="button"
								onClick={() => {
									setSelectedSpace("__all__");
									setSelectedDocId(null);
								}}
								className={cn(
									"inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition-colors",
									selectedSpace === "__all__"
										? "bg-primary text-primary-foreground"
										: "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
								)}
							>
								<span>全部</span>
								<span className="opacity-70">
									{spaces.reduce((sum, s) => sum + (s.documentCount || 0), 0)}
								</span>
							</button>
							{spaces.map((space) => (
								<button
									key={space.id}
									type="button"
									onClick={() => {
										setSelectedSpace(space.name);
										setSelectedDocId(null);
									}}
									className={cn(
										"inline-flex max-w-[180px] items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition-colors",
										selectedSpace === space.name
											? "bg-primary text-primary-foreground"
											: "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
									)}
									title={space.description ?? space.name}
								>
									<span className="truncate">{space.name}</span>
									<span className="shrink-0 opacity-70">
										{space.documentCount}
									</span>
								</button>
							))}
						</div>
					</div>

					{/* Error / Auth banner */}
					{topError && (
						<div className="m-2.5 flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
							<p className="break-words">{topError}</p>
							<Button
								type="button"
								size="sm"
								variant="outline"
								className="h-7 self-start text-xs"
								disabled={loginMutation.isPending}
								onClick={() => void handleLogin()}
							>
								{loginMutation.isPending ? (
									<LuLoaderCircle className="mr-1.5 size-3.5 animate-spin" />
								) : (
									<LuLogIn className="mr-1.5 size-3.5" />
								)}
								飞书 OAuth 登录
							</Button>
						</div>
					)}

					{/* Document List */}
					<ScrollArea className="min-h-0 flex-1">
						<div className="flex flex-col gap-1 p-2">
							{isLoadingLists && filteredDocs.length === 0 ? (
								<div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
									<LuLoaderCircle className="size-4 animate-spin" />
									<span>正在从妙搭加载项目文档…</span>
								</div>
							) : filteredDocs.length === 0 ? (
								<div className="py-12 text-center text-xs text-muted-foreground">
									暂无匹配的 HTML 文档
								</div>
							) : (
								filteredDocs.map((doc) => {
									const isSelected = doc.id === selectedDocId;
									return (
										<button
											key={doc.id}
											type="button"
											onClick={() => setSelectedDocId(doc.id)}
											className={cn(
												"flex w-full flex-col gap-1 rounded-lg border px-2.5 py-2 text-left transition-colors",
												isSelected
													? "border-primary/40 bg-accent/70 text-foreground"
													: "border-transparent hover:bg-muted/50",
											)}
										>
											<div className="flex items-start gap-1.5">
												<LuFileCode
													className={cn(
														"mt-0.5 size-3.5 shrink-0",
														isSelected
															? "text-highlight"
															: "text-muted-foreground",
													)}
												/>
												<span className="line-clamp-2 font-medium text-xs leading-snug">
													{doc.name}
												</span>
											</div>
											<div className="flex items-center justify-between gap-2 pl-5 text-[11px] text-muted-foreground">
												<span className="truncate rounded bg-muted/70 px-1.5 py-0.5 text-[10px]">
													{doc.projectName}
												</span>
												<span className="shrink-0 tabular-nums">
													{formatBytes(doc.fileSize)} ·{" "}
													{formatShortDate(doc.updatedAt)}
												</span>
											</div>
										</button>
									);
								})
							)}
						</div>
					</ScrollArea>
				</aside>
			)}

			{/* Right column: Sandboxed HTML Viewer */}
			<main className="flex min-w-0 flex-1 flex-col bg-background">
				{selectedDoc ? (
					<>
						<div className="flex items-center justify-between gap-3 border-b border-border px-3.5 py-2">
							<div className="flex min-w-0 items-center gap-2">
								<Button
									type="button"
									variant="ghost"
									size="icon"
									className="size-7 shrink-0"
									title={fullscreenPreview ? "展开文档列表" : "全屏阅读"}
									onClick={() => setFullscreenPreview((v) => !v)}
								>
									{fullscreenPreview ? (
										<LuMinimize2 className="size-3.5" />
									) : (
										<LuMaximize2 className="size-3.5" />
									)}
								</Button>
								<div className="flex min-w-0 flex-col">
									<span className="truncate font-medium text-sm">
										{selectedDoc.name}
									</span>
									<span className="truncate text-[11px] text-muted-foreground">
										{selectedDoc.projectName} ·{" "}
										{formatBytes(selectedDoc.fileSize)} · 更新于{" "}
										{formatShortDate(selectedDoc.updatedAt)}
									</span>
								</div>
							</div>

							<div className="flex shrink-0 items-center gap-1.5">
								<Button
									type="button"
									size="sm"
									variant="secondary"
									className="h-7 gap-1.5 text-xs"
									onClick={handleSendToAgent}
								>
									<LuSparkles className="size-3.5 text-highlight" />
									交给 Agent 修改
								</Button>
								<Button
									type="button"
									size="sm"
									variant="outline"
									className="h-7 gap-1.5 text-xs"
									disabled={createShareMutation.isPending}
									onClick={() => void handleCopyShare()}
								>
									{createShareMutation.isPending ? (
										<LuLoaderCircle className="size-3.5 animate-spin" />
									) : (
										<LuShare2 className="size-3.5" />
									)}
									分享链接
								</Button>
								<Button
									type="button"
									size="icon"
									variant="ghost"
									className="size-7"
									title="复制预览链接"
									onClick={() => void handleCopyPreviewUrl()}
								>
									<LuLink className="size-3.5" />
								</Button>
								<Button
									type="button"
									size="icon"
									variant="ghost"
									className="size-7"
									title="在浏览器中打开"
									onClick={() =>
										void openExternalMutation.mutateAsync({
											url:
												selectedDoc.workspaceUrl ??
												selectedDoc.previewUrl ??
												`${APP_BASE_URL}/view/${selectedDoc.id}`,
										})
									}
								>
									<LuExternalLink className="size-3.5" />
								</Button>
							</div>
						</div>

						<div className="relative min-h-0 flex-1">
							{readDocQuery.isLoading ? (
								<div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
									<LuLoaderCircle className="size-4 animate-spin" />
									<span>正在加载 HTML 报告…</span>
								</div>
							) : readDocQuery.data?.html ? (
								<iframe
									key={`${selectedDoc.id}:${selectedDoc.updatedAt}`}
									title={selectedDoc.name}
									srcDoc={readDocQuery.data.html}
									sandbox="allow-scripts allow-forms allow-downloads allow-modals"
									className="h-full w-full border-0 bg-white"
								/>
							) : (
								<div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-xs text-muted-foreground">
									<p>{readDocQuery.data?.error ?? "未能加载该 HTML 文档"}</p>
									<Button
										type="button"
										size="sm"
										variant="outline"
										onClick={() => void readDocQuery.refetch()}
									>
										重试
									</Button>
								</div>
							)}
						</div>
					</>
				) : (
					<div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
						<LuBookOpen className="size-8 opacity-40" />
						<p>在左侧选择一篇项目文档即可在沙盒中阅读</p>
					</div>
				)}
			</main>

			{/* Create Space Dialog */}
			<Dialog open={createSpaceOpen} onOpenChange={setCreateSpaceOpen} modal>
				<DialogContent className="max-w-[400px]">
					<DialogHeader>
						<DialogTitle>新建项目空间</DialogTitle>
						<DialogDescription>
							在妙搭项目文档台（app_17ht39p2fw7）中创建或复用同名空间。
						</DialogDescription>
					</DialogHeader>
					<div className="flex flex-col gap-3">
						<div className="flex flex-col gap-1.5">
							<Label htmlFor="new-space-name" className="text-xs">
								空间名称
							</Label>
							<Input
								id="new-space-name"
								value={newSpaceName}
								onChange={(e) => setNewSpaceName(e.target.value)}
								placeholder="例如：Vetta 评测"
								disabled={ensureSpaceMutation.isPending}
							/>
						</div>
						<div className="flex flex-col gap-1.5">
							<Label htmlFor="new-space-desc" className="text-xs">
								简介（可选）
							</Label>
							<Input
								id="new-space-desc"
								value={newSpaceDesc}
								onChange={(e) => setNewSpaceDesc(e.target.value)}
								placeholder="项目背景或归档范围"
								disabled={ensureSpaceMutation.isPending}
							/>
						</div>
					</div>
					<DialogFooter>
						<Button
							type="button"
							variant="ghost"
							onClick={() => setCreateSpaceOpen(false)}
						>
							取消
						</Button>
						<Button
							type="button"
							disabled={ensureSpaceMutation.isPending || !newSpaceName.trim()}
							onClick={() => void handleCreateSpace()}
						>
							{ensureSpaceMutation.isPending ? (
								<>
									<LuLoaderCircle className="mr-1.5 size-3.5 animate-spin" />
									创建中…
								</>
							) : (
								"确定"
							)}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Upload HTML Dialog */}
			<Dialog open={uploadOpen} onOpenChange={setUploadOpen} modal>
				<DialogContent className="max-w-[440px]">
					<DialogHeader>
						<DialogTitle>上传本地 HTML 到项目文档台</DialogTitle>
						<DialogDescription>
							同名文档默认原位更新并保留历史版本，预览链与分享链不变。
						</DialogDescription>
					</DialogHeader>
					<div className="flex flex-col gap-3">
						<div className="flex flex-col gap-1.5">
							<Label htmlFor="upload-space" className="text-xs">
								目标项目空间
							</Label>
							<Input
								id="upload-space"
								list="project-docs-space-options"
								value={uploadSpace}
								onChange={(e) => setUploadSpace(e.target.value)}
								placeholder="输入已有空间名或新空间名"
								disabled={uploadFileMutation.isPending}
							/>
							<datalist id="project-docs-space-options">
								{spaces.map((s) => (
									<option key={s.id} value={s.name} />
								))}
							</datalist>
						</div>
						<div className="flex flex-col gap-1.5">
							<Label htmlFor="upload-file" className="text-xs">
								本地 HTML 文件
							</Label>
							<div className="flex gap-1.5">
								<Input
									id="upload-file"
									value={uploadFilePath}
									onChange={(e) => setUploadFilePath(e.target.value)}
									placeholder="/path/to/report.html"
									className="flex-1 font-mono text-xs"
									disabled={uploadFileMutation.isPending}
								/>
								<Button
									type="button"
									variant="outline"
									onClick={() => void handlePickHtml()}
									disabled={
										uploadFileMutation.isPending ||
										pickHtmlFileMutation.isPending
									}
								>
									选择文件
								</Button>
							</div>
						</div>
						<div className="flex flex-col gap-1.5">
							<Label htmlFor="upload-title" className="text-xs">
								文档展示名称（可选）
							</Label>
							<Input
								id="upload-title"
								value={uploadTitle}
								onChange={(e) => setUploadTitle(e.target.value)}
								placeholder="留空则默认取文件名"
								disabled={uploadFileMutation.isPending}
							/>
						</div>
					</div>
					<DialogFooter>
						<Button
							type="button"
							variant="ghost"
							onClick={() => setUploadOpen(false)}
						>
							取消
						</Button>
						<Button
							type="button"
							disabled={
								uploadFileMutation.isPending ||
								!uploadSpace.trim() ||
								!uploadFilePath.trim()
							}
							onClick={() => void handleUploadFile()}
						>
							{uploadFileMutation.isPending ? (
								<>
									<LuLoaderCircle className="mr-1.5 size-3.5 animate-spin" />
									上传中…
								</>
							) : (
								"上传归档"
							)}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
