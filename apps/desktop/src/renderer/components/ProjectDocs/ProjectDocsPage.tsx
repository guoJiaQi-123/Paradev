import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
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
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "@superset/ui/resizable";
import { ScrollArea } from "@superset/ui/scroll-area";
import { toast } from "@superset/ui/sonner";
import { cn } from "@superset/ui/utils";
import {
	type ComponentRef,
	type ReactNode,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	LuBookOpen,
	LuChevronRight,
	LuExternalLink,
	LuFileCode,
	LuFiles,
	LuFolder,
	LuFolderOpen,
	LuFolderPlus,
	LuLink,
	LuListTree,
	LuLoaderCircle,
	LuLogIn,
	LuMaximize2,
	LuMinimize2,
	LuRefreshCw,
	LuSearch,
	LuShare2,
	LuSparkles,
	LuUpload,
	LuX,
} from "react-icons/lu";
import { useOpenNewWorkspace } from "renderer/hooks/useOpenNewWorkspace";
import { electronTrpc } from "renderer/lib/electron-trpc";
import {
	PROJECT_DOCS_URL,
	type ProjectDocsLink,
} from "renderer/lib/projectDocsLink";
import { useNewWorkspaceDraftStore } from "renderer/stores/new-workspace-draft";
import {
	allBranchKeys,
	ancestorKeys,
	buildDocTree,
	type DocTreeNode,
} from "./buildDocTree";
import { LinkedDocStatus } from "./components/LinkedDocStatus";

// Spaces | report tree | preview, in percent; double-clicking a divider restores this.
const DEFAULT_LAYOUT = [18, 24, 58];
const SPACE_STORAGE_KEY = "paradev.projectDocs.selectedSpace";
const DOC_STORAGE_KEY = "paradev.projectDocs.selectedDoc";
// Hovering a report starts its download; huge ones wait for a real click.
const PREFETCH_MAX_BYTES = 5 * 1024 * 1024;
const PREFETCH_DELAY_MS = 120;

function SearchInput({
	value,
	onChange,
	placeholder,
	label,
}: {
	value: string;
	onChange: (value: string) => void;
	placeholder: string;
	label: string;
}) {
	return (
		<div className="relative min-w-0 flex-1">
			<LuSearch className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
			<Input
				value={value}
				onChange={(e) => onChange(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Escape" && value) {
						e.stopPropagation();
						onChange("");
					}
				}}
				placeholder={placeholder}
				aria-label={label}
				className="h-8 px-8 text-xs"
			/>
			{value && (
				<button
					type="button"
					aria-label="清空"
					title="清空（Esc）"
					onClick={() => onChange("")}
					className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
				>
					<LuX className="size-3.5" />
				</button>
			)}
		</div>
	);
}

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

function ColumnDivider({
	onDragging,
	onReset,
}: {
	onDragging: (dragging: boolean) => void;
	onReset: () => void;
}) {
	return (
		<ResizableHandle
			hitAreaSize="large"
			onDragging={onDragging}
			onDoubleClick={onReset}
			title="拖动调整宽度，双击恢复默认"
			className="transition-colors data-[resize-handle-state=drag]:bg-primary/60 data-[resize-handle-state=hover]:bg-primary/40"
		/>
	);
}

export function ProjectDocsPage({ link }: { link: ProjectDocsLink }) {
	const openNewWorkspace = useOpenNewWorkspace();
	// Remember where the reader was, so leaving the page and coming back keeps the same report open.
	const [selectedSpace, setSelectedSpace] = useState<string>(
		() =>
			link.space ??
			(link.doc ? null : localStorage.getItem(SPACE_STORAGE_KEY)) ??
			"__all__",
	);
	const [searchInput, setSearchInput] = useState("");
	const [selectedDocId, setSelectedDocId] = useState<string | null>(
		() =>
			link.doc ?? (link.space ? null : localStorage.getItem(DOC_STORAGE_KEY)),
	);
	const [fullscreenPreview, setFullscreenPreview] = useState(false);
	const [spaceFilter, setSpaceFilter] = useState("");
	const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
	const [resizing, setResizing] = useState(false);
	const panelGroupRef = useRef<ComponentRef<typeof ResizablePanelGroup>>(null);
	const treeRef = useRef<HTMLDivElement>(null);
	const scrollToDocRef = useRef<string | null>(null);

	useEffect(() => {
		localStorage.setItem(SPACE_STORAGE_KEY, selectedSpace);
	}, [selectedSpace]);
	useEffect(() => {
		if (selectedDocId) localStorage.setItem(DOC_STORAGE_KEY, selectedDocId);
		scrollToDocRef.current = selectedDocId;
	}, [selectedDocId]);
	// Bring a newly selected report into view once its folders have rendered open.
	useEffect(() => {
		const id = scrollToDocRef.current;
		if (!id) return;
		const row = treeRef.current?.querySelector(
			`[data-doc-id="${CSS.escape(id)}"]`,
		);
		if (row) {
			row.scrollIntoView({ block: "nearest" });
			scrollToDocRef.current = null;
		}
	});

	// Modals
	const [createSpaceOpen, setCreateSpaceOpen] = useState(false);
	const [newSpaceName, setNewSpaceName] = useState("");
	const [newSpaceDesc, setNewSpaceDesc] = useState("");

	const [uploadOpen, setUploadOpen] = useState(false);
	const [uploadSpace, setUploadSpace] = useState("");
	const [uploadFilePath, setUploadFilePath] = useState("");
	const [uploadTitle, setUploadTitle] = useState("");

	const utils = electronTrpc.useUtils();

	// Paint the last known lists from disk at once; the network result replaces them when it lands.
	const snapshot = electronTrpc.projectDocs.snapshot.useQuery(undefined, {
		staleTime: Number.POSITIVE_INFINITY,
		refetchOnWindowFocus: false,
	}).data;

	const spacesQuery = electronTrpc.projectDocs.listSpaces.useQuery(undefined, {
		staleTime: 30_000,
		refetchOnWindowFocus: false,
		placeholderData: snapshot
			? { spaces: snapshot.spaces, skipped: 0, error: null }
			: undefined,
	});

	const docsQuery = electronTrpc.projectDocs.listDocs.useQuery(undefined, {
		staleTime: 30_000,
		refetchOnWindowFocus: false,
		placeholderData: snapshot
			? { documents: snapshot.documents, skipped: 0, error: null }
			: undefined,
	});

	const refetchLists = async () => {
		await Promise.all([
			utils.projectDocs.listSpaces.fetch({ forceRefresh: true }),
			utils.projectDocs.listDocs.fetch({ forceRefresh: true }),
		]);
		await Promise.all([
			utils.projectDocs.listSpaces.invalidate(),
			utils.projectDocs.listDocs.invalidate(),
		]);
	};

	// An agent links a report right after it uploads it, so the known lists may not have it yet.
	const [linkChecked, setLinkChecked] = useState(!link.doc && !link.space);
	const refetchListsRef = useRef(refetchLists);
	useEffect(() => {
		if (!link.doc && !link.space) return;
		void refetchListsRef
			.current()
			.catch(() => undefined)
			.finally(() => setLinkChecked(true));
	}, [link.doc, link.space]);

	const spaces = spacesQuery.data?.spaces ?? [];
	const allDocs = docsQuery.data?.documents ?? [];

	const isActiveSpace = (space: { id: string; name: string }) =>
		selectedSpace === space.id || selectedSpace === space.name;
	const activeSpaceName = spaces.find(isActiveSpace)?.name ?? selectedSpace;

	// A remembered space may have been deleted or renamed since; fall back to all docs.
	const spacesLoaded = Boolean(spacesQuery.data && !spacesQuery.data.error);
	const selectedSpaceExists =
		selectedSpace === "__all__" ||
		(selectedSpace === link.space && !linkChecked) ||
		spaces.some(isActiveSpace);
	useEffect(() => {
		if (spacesLoaded && !selectedSpaceExists) setSelectedSpace("__all__");
	}, [spacesLoaded, selectedSpaceExists]);

	const visibleSpaces = useMemo(() => {
		const q = spaceFilter.trim().toLowerCase();
		return q
			? spaces.filter((s) =>
					`${s.name} ${s.description ?? ""}`.toLowerCase().includes(q),
				)
			: spaces;
	}, [spaces, spaceFilter]);

	const spaceDocs = useMemo(
		() =>
			selectedSpace === "__all__"
				? allDocs
				: allDocs.filter(
						(doc) =>
							doc.projectId === selectedSpace ||
							doc.projectName === selectedSpace,
					),
		[allDocs, selectedSpace],
	);

	const searching = searchInput.trim().length > 0;
	const filteredDocs = useMemo(() => {
		const q = searchInput.trim().toLowerCase();
		return q
			? spaceDocs.filter((doc) =>
					`${doc.name} ${doc.projectName} ${doc.folderPath}`
						.toLowerCase()
						.includes(q),
				)
			: spaceDocs;
	}, [spaceDocs, searchInput]);

	const tree = useMemo(
		() => buildDocTree(filteredDocs, selectedSpace === "__all__"),
		[filteredDocs, selectedSpace],
	);
	const branchKeys = useMemo(() => allBranchKeys(tree), [tree]);
	const anyBranchOpen = branchKeys.some((key) => expanded.has(key));

	// Keep the selected report visible: open the folders (and parent reports) around it.
	useEffect(() => {
		const keys = selectedDocId ? ancestorKeys(tree, selectedDocId) : null;
		if (!keys?.length) return;
		setExpanded((prev) =>
			keys.every((k) => prev.has(k)) ? prev : new Set([...prev, ...keys]),
		);
	}, [tree, selectedDocId]);

	const toggleNode = (key: string) =>
		setExpanded((prev) => {
			const next = new Set(prev);
			if (!next.delete(key)) next.add(key);
			return next;
		});

	const selectedDoc = useMemo(
		() => allDocs.find((d) => d.id === selectedDocId) ?? null,
		[allDocs, selectedDocId],
	);

	const linkedDocMissing =
		!selectedDoc && link.doc !== undefined && selectedDocId === link.doc;
	const linkedDocPlaced = useRef(false);
	useEffect(() => {
		if (linkedDocPlaced.current || !link.doc || selectedDoc?.id !== link.doc)
			return;
		linkedDocPlaced.current = true;
		setSelectedSpace(selectedDoc.projectId);
	}, [link.doc, selectedDoc]);

	// Once the list is in, select the newest report when nothing (or a since-deleted report) is selected.
	const docsLoaded = Boolean(docsQuery.data);
	useEffect(() => {
		if (
			docsLoaded &&
			!selectedDoc &&
			!linkedDocMissing &&
			filteredDocs.length > 0
		) {
			setSelectedDocId(filteredDocs[0]?.id ?? null);
		}
	}, [docsLoaded, selectedDoc, linkedDocMissing, filteredDocs]);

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

	// Start downloading a report while the pointer rests on it, so the click opens it from cache.
	const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
		undefined,
	);
	useEffect(() => () => clearTimeout(hoverTimer.current), []);
	const prefetchDoc = (doc: {
		id: string;
		updatedAt: string;
		fileSize: number;
	}) => {
		clearTimeout(hoverTimer.current);
		if (doc.fileSize > PREFETCH_MAX_BYTES) return;
		hoverTimer.current = setTimeout(() => {
			void utils.projectDocs.readDoc.prefetch(
				{ documentId: doc.id, updatedAt: doc.updatedAt },
				{ staleTime: 5 * 60_000 },
			);
		}, PREFETCH_DELAY_MS);
	};
	const cancelPrefetch = () => clearTimeout(hoverTimer.current);

	const createShareMutation =
		electronTrpc.projectDocs.createShare.useMutation();
	const ensureSpaceMutation =
		electronTrpc.projectDocs.ensureSpace.useMutation();
	const pickHtmlFileMutation =
		electronTrpc.projectDocs.pickHtmlFile.useMutation();
	const uploadFileMutation = electronTrpc.projectDocs.uploadFile.useMutation();
	const loginMutation = electronTrpc.projectDocs.login.useMutation();
	const openUrlMutation = electronTrpc.external.openUrl.useMutation();

	const handleRefreshAll = async () => {
		try {
			await refetchLists();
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
			(selectedDoc ? `${PROJECT_DOCS_URL}/view/${selectedDoc.id}` : "");
		if (!url) return;
		await navigator.clipboard.writeText(url);
		toast.success("已复制预览链接", { description: url });
	};

	const handleSendToAgent = () => {
		if (!selectedDoc) return;
		const previewUrl =
			selectedDoc.previewUrl ?? `${PROJECT_DOCS_URL}/view/${selectedDoc.id}`;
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
			toast.info("正在登录飞书，需要授权时会打开浏览器…");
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
	const skippedRows =
		(spacesQuery.data?.skipped ?? 0) + (docsQuery.data?.skipped ?? 0);
	const isLoadingLists = spacesQuery.isLoading || docsQuery.isLoading;
	const totalDocCount = spaces.reduce(
		(sum, s) => sum + (s.documentCount || 0),
		0,
	);

	const resetLayout = () => panelGroupRef.current?.setLayout(DEFAULT_LAYOUT);

	// Default the upload target to the space being read, not an arbitrary first space.
	const openUpload = () => {
		setUploadSpace(
			selectedSpace === "__all__"
				? (selectedDoc?.projectName ?? spaces[0]?.name ?? "")
				: activeSpaceName,
		);
		setUploadOpen(true);
	};

	const emptyTreeMessage =
		topError && allDocs.length === 0
			? "文档列表加载失败，请看左侧提示"
			: searching
				? `没有匹配「${searchInput.trim()}」的报告`
				: "这个空间还没有报告";

	const renderNodes = (
		nodes: DocTreeNode<(typeof allDocs)[number]>[],
		depth: number,
	): ReactNode =>
		nodes.map((node) => {
			const open = searching || expanded.has(node.key);
			const indent = { paddingLeft: `${depth * 14 + 4}px` };
			const chevron = (
				<LuChevronRight
					className={cn(
						"size-3 shrink-0 text-muted-foreground transition-transform",
						open && "rotate-90",
					)}
				/>
			);
			if (node.kind === "folder") {
				const FolderIcon = open ? LuFolderOpen : LuFolder;
				return (
					<div key={node.key}>
						<button
							type="button"
							aria-expanded={open}
							onClick={() => toggleNode(node.key)}
							style={indent}
							title={`${node.name}（${node.count} 份）`}
							className="flex h-7 w-full items-center gap-1 rounded-md pr-2 text-left text-xs hover:bg-muted/60"
						>
							<span className="flex size-4 shrink-0 items-center justify-center">
								{chevron}
							</span>
							<FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
							<span className="min-w-0 flex-1 truncate">{node.name}</span>
							<span className="shrink-0 rounded bg-muted px-1.5 text-[10px] text-muted-foreground tabular-nums">
								{node.count}
							</span>
						</button>
						{open && renderNodes(node.children, depth + 1)}
					</div>
				);
			}
			const { doc } = node;
			const isSelected = doc.id === selectedDocId;
			return (
				<div key={node.key}>
					<div
						style={indent}
						data-doc-id={doc.id}
						className={cn(
							"flex h-7 items-center gap-1 rounded-md pr-2 text-xs",
							isSelected
								? "bg-accent font-medium text-foreground"
								: "hover:bg-muted/60",
						)}
					>
						{node.children.length > 0 ? (
							<button
								type="button"
								aria-expanded={open}
								aria-label={open ? "收起子报告" : "展开子报告"}
								onClick={() => toggleNode(node.key)}
								className="flex size-4 shrink-0 items-center justify-center"
							>
								{chevron}
							</button>
						) : (
							<span className="size-4 shrink-0" />
						)}
						<button
							type="button"
							onClick={() => setSelectedDocId(doc.id)}
							onMouseEnter={() => prefetchDoc(doc)}
							onMouseLeave={cancelPrefetch}
							onFocus={() => prefetchDoc(doc)}
							title={`${doc.name}\n${doc.projectName} · ${formatBytes(doc.fileSize)} · ${formatShortDate(doc.updatedAt)}`}
							className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
						>
							<LuFileCode
								className={cn(
									"size-3.5 shrink-0",
									isSelected ? "text-highlight" : "text-muted-foreground",
								)}
							/>
							<span className="truncate">{doc.name}</span>
						</button>
					</div>
					{open && renderNodes(node.children, depth + 1)}
				</div>
			);
		});

	return (
		<div className="flex h-full min-h-0 flex-1 overflow-hidden bg-background text-foreground">
			<ResizablePanelGroup
				ref={panelGroupRef}
				direction="horizontal"
				autoSaveId="project-docs-columns"
			>
				{/* Left columns: project spaces, then the report tree of the chosen space */}
				{!fullscreenPreview && (
					<>
						<ResizablePanel
							id="project-docs-spaces"
							order={1}
							defaultSize={DEFAULT_LAYOUT[0]}
							minSize={12}
							maxSize={35}
						>
							<aside className="flex h-full flex-col bg-card/30">
								<div className="flex items-start justify-between gap-2 px-3 pt-3 pb-2">
									<div className="flex min-w-0 items-center gap-2">
										<LuBookOpen className="size-4 shrink-0 text-highlight" />
										<div className="flex min-w-0 flex-col">
											<span className="truncate font-medium text-sm">
												项目文档台
											</span>
											<span className="truncate text-[11px] text-muted-foreground">
												{spaces.length} 个项目空间 · {totalDocCount} 份
											</span>
										</div>
									</div>
									<div className="flex shrink-0 items-center">
										<Button
											type="button"
											variant="ghost"
											size="icon"
											className="size-7"
											title="刷新列表"
											aria-label="刷新列表"
											disabled={spacesQuery.isFetching || docsQuery.isFetching}
											onClick={() => void handleRefreshAll()}
										>
											<SpinningIcon
												icon={LuRefreshCw}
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
											aria-label="在浏览器打开妙搭原站"
											onClick={() => openUrlMutation.mutate(PROJECT_DOCS_URL)}
										>
											<LuExternalLink className="size-3.5" />
										</Button>
									</div>
								</div>
								<div className="px-3 pb-2">
									<Button
										type="button"
										variant="outline"
										size="sm"
										className="h-8 w-full gap-1.5 text-xs"
										onClick={() => setCreateSpaceOpen(true)}
									>
										<LuFolderPlus className="size-3.5" />
										新建项目空间
									</Button>
								</div>

								<div className="px-2">
									<button
										type="button"
										onClick={() => {
											setSelectedSpace("__all__");
											setSelectedDocId(null);
										}}
										className={cn(
											"flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs transition-colors",
											selectedSpace === "__all__"
												? "bg-accent font-medium text-foreground"
												: "hover:bg-muted/60",
										)}
									>
										<LuFiles className="size-3.5 shrink-0 text-muted-foreground" />
										<span className="flex-1">全部文档</span>
										<span className="text-[11px] text-muted-foreground tabular-nums">
											{totalDocCount}
										</span>
									</button>
								</div>

								<div className="flex flex-col gap-1.5 px-3 pt-3 pb-1.5">
									<span className="text-[11px] text-muted-foreground">
										项目空间（
										{spaceFilter.trim()
											? `${visibleSpaces.length} / ${spaces.length}`
											: spaces.length}
										）
									</span>
									<SearchInput
										value={spaceFilter}
										onChange={setSpaceFilter}
										placeholder="筛选项目空间…"
										label="筛选项目空间"
									/>
								</div>

								{topError && (
									<div className="mx-2.5 my-1.5 flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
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
												<SpinningIcon
													icon={LuLoaderCircle}
													className="mr-1.5 size-3.5 animate-spin"
												/>
											) : (
												<LuLogIn className="mr-1.5 size-3.5" />
											)}
											飞书 OAuth 登录
										</Button>
									</div>
								)}
								{skippedRows > 0 && (
									<p className="mx-2.5 my-1 rounded-md bg-muted px-2.5 py-1.5 text-[11px] text-muted-foreground">
										有 {skippedRows} 条数据缺少
										ID，已跳过；可能是妙搭接口改了格式
									</p>
								)}

								<ScrollArea className="min-h-0 flex-1">
									<div className="flex flex-col gap-0.5 px-2 pb-2">
										{spacesQuery.isLoading && spaces.length === 0 && (
											<div className="flex items-center justify-center gap-2 py-6 text-[11px] text-muted-foreground">
												<SpinningIcon
													icon={LuLoaderCircle}
													className="size-3.5 animate-spin"
												/>
												<span>正在加载项目空间…</span>
											</div>
										)}
										{visibleSpaces.map((space) => {
											const active = isActiveSpace(space);
											return (
												<button
													key={space.id}
													type="button"
													onClick={() => {
														setSelectedSpace(space.id);
														setSelectedDocId(null);
													}}
													title={
														space.description
															? `${space.name}\n${space.description}`
															: space.name
													}
													aria-current={active ? "true" : undefined}
													className={cn(
														"flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
														active
															? "bg-accent text-foreground"
															: "hover:bg-muted/60",
													)}
												>
													<LuFolder
														className={cn(
															"mt-0.5 size-3.5 shrink-0",
															active
																? "text-highlight"
																: "text-muted-foreground",
														)}
													/>
													<div className="flex min-w-0 flex-1 flex-col">
														<span
															className={cn(
																"truncate text-xs",
																active && "font-medium",
															)}
														>
															{space.name}
														</span>
														{space.description && (
															<span className="truncate text-[11px] text-muted-foreground">
																{space.description}
															</span>
														)}
													</div>
													<span className="mt-0.5 shrink-0 text-[11px] text-muted-foreground tabular-nums">
														{space.documentCount}
													</span>
												</button>
											);
										})}
										{!spacesQuery.isLoading && visibleSpaces.length === 0 && (
											<p className="py-6 text-center text-[11px] text-muted-foreground">
												{spaceFilter.trim()
													? "没有匹配的项目空间"
													: "还没有项目空间"}
											</p>
										)}
									</div>
								</ScrollArea>
							</aside>
						</ResizablePanel>

						<ColumnDivider onDragging={setResizing} onReset={resetLayout} />

						<ResizablePanel
							id="project-docs-tree"
							order={2}
							defaultSize={DEFAULT_LAYOUT[1]}
							minSize={15}
							maxSize={45}
						>
							<section className="flex h-full flex-col">
								<div className="flex items-center gap-1.5 border-b border-border px-2.5 py-2">
									<SearchInput
										value={searchInput}
										onChange={setSearchInput}
										placeholder={
											selectedSpace === "__all__"
												? "搜索报告、目录或空间…"
												: `在「${activeSpaceName}」中搜索…`
										}
										label="搜索报告"
									/>
									<Button
										type="button"
										variant="outline"
										size="sm"
										className="h-8 shrink-0 gap-1.5 px-2.5 text-xs"
										title="上传本地 HTML"
										onClick={openUpload}
									>
										<LuUpload className="size-3.5" />
										上传
									</Button>
								</div>

								<div className="flex items-center justify-between px-3 pt-2.5 pb-1">
									<span className="flex items-center gap-1.5 font-medium text-xs">
										<LuListTree className="size-3.5 text-muted-foreground" />
										报告目录树
									</span>
									{branchKeys.length > 0 && (
										<button
											type="button"
											disabled={searching}
											title={searching ? "搜索时会展开全部" : undefined}
											onClick={() =>
												setExpanded(
													anyBranchOpen ? new Set() : new Set(branchKeys),
												)
											}
											className="text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-40"
										>
											{anyBranchOpen ? "折叠全部" : "展开全部"}
										</button>
									)}
								</div>

								<ScrollArea className="min-h-0 flex-1">
									<div ref={treeRef} className="flex flex-col px-1.5 pb-2">
										<div
											className="flex h-7 items-center gap-1.5 px-2 text-muted-foreground text-xs"
											title={
												selectedSpace === "__all__"
													? undefined
													: activeSpaceName
											}
										>
											<LuFiles className="size-3.5 shrink-0" />
											<span className="flex-1 truncate">
												{selectedSpace === "__all__"
													? "全部 HTML 报告"
													: activeSpaceName}
											</span>
											<span className="rounded bg-muted px-1.5 text-[10px] tabular-nums">
												{filteredDocs.length}
											</span>
										</div>
										{isLoadingLists && filteredDocs.length === 0 ? (
											<div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
												<SpinningIcon
													icon={LuLoaderCircle}
													className="size-4 animate-spin"
												/>
												<span>正在从妙搭加载项目文档…</span>
											</div>
										) : filteredDocs.length === 0 ? (
											<div className="flex flex-col items-center gap-2 px-4 py-12 text-center text-xs text-muted-foreground">
												<p className="break-all">{emptyTreeMessage}</p>
												{searching ? (
													<Button
														type="button"
														size="sm"
														variant="outline"
														className="h-7 text-xs"
														onClick={() => setSearchInput("")}
													>
														清空搜索
													</Button>
												) : (
													!topError && (
														<Button
															type="button"
															size="sm"
															variant="outline"
															className="h-7 gap-1.5 text-xs"
															onClick={openUpload}
														>
															<LuUpload className="size-3.5" />
															上传 HTML
														</Button>
													)
												)}
											</div>
										) : (
											renderNodes(tree, 0)
										)}
									</div>
								</ScrollArea>

								<div className="border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground">
									共 {spaceDocs.length} 份 · 已显示 {filteredDocs.length} 份
								</div>
							</section>
						</ResizablePanel>

						<ColumnDivider onDragging={setResizing} onReset={resetLayout} />
					</>
				)}

				{/* Right column: Sandboxed HTML Viewer */}
				<ResizablePanel
					id="project-docs-preview"
					order={3}
					defaultSize={DEFAULT_LAYOUT[2]}
					minSize={30}
				>
					<main className="@container flex h-full min-w-0 flex-col bg-background">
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
											aria-label={
												fullscreenPreview ? "展开文档列表" : "全屏阅读"
											}
											onClick={() => setFullscreenPreview((v) => !v)}
										>
											{fullscreenPreview ? (
												<LuMinimize2 className="size-3.5" />
											) : (
												<LuMaximize2 className="size-3.5" />
											)}
										</Button>
										<div
											className="flex min-w-0 flex-col"
											title={selectedDoc.name}
										>
											<span className="truncate font-medium text-sm">
												{selectedDoc.name}
											</span>
											<span className="truncate text-[11px] text-muted-foreground">
												{selectedDoc.projectName}
												{selectedDoc.folderPath
													? ` / ${selectedDoc.folderPath}`
													: ""}{" "}
												· {formatBytes(selectedDoc.fileSize)} · 更新于{" "}
												{formatShortDate(selectedDoc.updatedAt)}
											</span>
										</div>
									</div>

									{/* Narrow previews keep the actions as icons so the title stays readable. */}
									<div className="flex shrink-0 items-center gap-1.5">
										<Button
											type="button"
											size="sm"
											variant="secondary"
											className="h-7 gap-1.5 px-2 text-xs"
											title="交给 Agent 修改"
											aria-label="交给 Agent 修改"
											onClick={handleSendToAgent}
										>
											<LuSparkles className="size-3.5 text-highlight" />
											<span className="hidden @min-[640px]:inline">
												交给 Agent 修改
											</span>
										</Button>
										<Button
											type="button"
											size="sm"
											variant="outline"
											className="h-7 gap-1.5 px-2 text-xs"
											title="生成并复制分享链接"
											aria-label="生成并复制分享链接"
											disabled={createShareMutation.isPending}
											onClick={() => void handleCopyShare()}
										>
											{createShareMutation.isPending ? (
												<SpinningIcon
													icon={LuLoaderCircle}
													className="size-3.5 animate-spin"
												/>
											) : (
												<LuShare2 className="size-3.5" />
											)}
											<span className="hidden @min-[640px]:inline">
												分享链接
											</span>
										</Button>
										<Button
											type="button"
											size="icon"
											variant="ghost"
											className="size-7"
											title="复制预览链接"
											aria-label="复制预览链接"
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
											aria-label="在浏览器中打开"
											onClick={() =>
												openUrlMutation.mutate(
													selectedDoc.workspaceUrl ??
														selectedDoc.previewUrl ??
														`${PROJECT_DOCS_URL}/view/${selectedDoc.id}`,
												)
											}
										>
											<LuExternalLink className="size-3.5" />
										</Button>
									</div>
								</div>

								<div className="relative min-h-0 flex-1">
									{readDocQuery.isLoading ? (
										<div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
											<SpinningIcon
												icon={LuLoaderCircle}
												className="size-4 animate-spin"
											/>
											<span>正在加载 HTML 报告…</span>
										</div>
									) : readDocQuery.data?.url ? (
										<iframe
											key={`${selectedDoc.id}:${selectedDoc.updatedAt}`}
											title={selectedDoc.name}
											// Served with its own policy; a srcdoc frame would inherit
											// the app's, which blocks the report's inline scripts.
											src={readDocQuery.data.url}
											sandbox="allow-scripts allow-forms allow-downloads allow-modals"
											// The iframe would swallow pointer events mid-drag and stall the divider.
											className={cn(
												"h-full w-full border-0 bg-white",
												resizing && "pointer-events-none",
											)}
										/>
									) : (
										<div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-xs text-muted-foreground">
											<p>
												{readDocQuery.data?.error ?? "未能加载该 HTML 文档"}
											</p>
											<Button
												type="button"
												size="sm"
												variant="outline"
												disabled={readDocQuery.isFetching}
												onClick={() => void readDocQuery.refetch()}
											>
												{readDocQuery.isFetching && (
													<SpinningIcon
														icon={LuLoaderCircle}
														className="mr-1.5 size-3.5 animate-spin"
													/>
												)}
												重试
											</Button>
										</div>
									)}
								</div>
							</>
						) : (
							<div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
								{linkedDocMissing ? (
									<LinkedDocStatus
										status={
											!linkChecked
												? "searching"
												: topError
													? "offline"
													: "missing"
										}
										onOpenInBrowser={() =>
											openUrlMutation.mutate(
												`${PROJECT_DOCS_URL}/view/${link.doc}`,
											)
										}
									/>
								) : isLoadingLists ? (
									<>
										<SpinningIcon
											icon={LuLoaderCircle}
											className="size-5 animate-spin opacity-60"
										/>
										<p>正在加载项目文档…</p>
									</>
								) : (
									<>
										<LuBookOpen className="size-8 opacity-40" />
										<p>在左侧选择一篇项目文档即可在沙盒中阅读</p>
									</>
								)}
							</div>
						)}
					</main>
				</ResizablePanel>
			</ResizablePanelGroup>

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
									<SpinningIcon
										icon={LuLoaderCircle}
										className="mr-1.5 size-3.5 animate-spin"
									/>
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
									<SpinningIcon
										icon={LuLoaderCircle}
										className="mr-1.5 size-3.5 animate-spin"
									/>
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
