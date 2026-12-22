import { acpHarnessForPreset } from "@superset/chat/core";
import {
	activeMembers,
	checkNickname,
	FULL_ACCESS_MODE,
	MAX_MEMBERS,
	MIN_MEMBERS,
	MODERATOR,
	moderatorExcerpt,
	needsResearch,
	type PauseReason,
	pendingQuestion,
	pickNickname,
	type Room,
	type RoomMember,
	type RoomMessage,
	type RoomMode,
	type RoomStatus,
	type TurnOrder,
	topicTitle,
	transcriptMarkdown,
} from "@superset/host-service/discussion-rooms";
import { displayModels } from "@superset/shared/model-display";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@superset/ui/alert-dialog";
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
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@superset/ui/dropdown-menu";
import { Input } from "@superset/ui/input";
import { Label } from "@superset/ui/label";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "@superset/ui/resizable";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@superset/ui/select";
import { toast } from "@superset/ui/sonner";
import { Switch } from "@superset/ui/switch";
import { Textarea } from "@superset/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@superset/ui/toggle-group";
import { cn } from "@superset/ui/utils";
import {
	type KeyboardEvent,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	LuArrowDown,
	LuChevronDown,
	LuColumns3,
	LuCopy,
	LuEllipsis,
	LuFileText,
	LuFolderGit2,
	LuLoaderCircle,
	LuMessageCircleQuestion,
	LuMessagesSquare,
	LuPencil,
	LuPlay,
	LuPlus,
	LuRotateCcw,
	LuSend,
	LuSquare,
	LuTrash2,
	LuUserMinus,
	LuUserPlus,
	LuUsers,
	LuX,
} from "react-icons/lu";
import { CommentBody } from "renderer/components/CommentBody";
import { useHostProjects } from "renderer/hooks/host-projects/useHostProjects";
import { useAgentChoices } from "renderer/hooks/useAgentChoices";
import { useAgentModelCatalog } from "renderer/hooks/useAgentModelCatalog";
import { useModelDisplay } from "renderer/hooks/useModelDisplay";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { AgentModelSelect } from "./components/AgentModelSelect";
import { useHostUrlResolver } from "./DiscussionRoomsSync";
import { IssueList, StanceChips } from "./IssueList";
import { useOpenRoomChats } from "./openRoomChats";
import {
	addMember,
	createRoom,
	deleteRoom,
	isLive,
	type ListedRoom,
	type NewMember,
	postMessage,
	removeMember,
	renameMember,
	retrySpeaker,
	SELECTED_KEY,
	speakNow,
	startRounds,
	stopRoom,
	summarize,
	updateRoom,
	useRoomsStore,
} from "./roomEngine";

const WORKSPACE_KEY = "paradev.discussionRoom.workspace";
/** The new-room form as last left, so closing it by accident loses nothing. */
const DRAFT_KEY = "paradev.discussionRoom.draft";
const COLORS = [
	"bg-sky-500",
	"bg-violet-500",
	"bg-amber-500",
	"bg-emerald-500",
	"bg-rose-500",
	"bg-indigo-500",
	"bg-teal-500",
	"bg-orange-500",
];
const MODE_LABEL: Record<RoomMode, string> = {
	random: "随机发言",
	manual: "我来指定",
};
const ORDER_LABEL: Record<TurnOrder, string> = {
	parallel: "同时发言",
	sequential: "轮流发言",
};
const ORDER_HINT: Record<TurnOrder, string> = {
	parallel: "每轮所有人同时回应上一轮结束时的讨论，互不影响，速度也快",
	sequential: "每轮按随机顺序一个接一个说，后面的人能看到前面的人刚说的话",
};
const STATUS_LABEL: Record<RoomStatus, string> = {
	idle: "未开始",
	running: "讨论中",
	paused: "已暂停",
	summarizing: "正在总结",
};
const PAUSE_HINT: Record<PauseReason, string> = {
	research:
		"大家调研完了，有人在问你：在下面补充信息，然后点「开始讨论」，大家会带着所有简报和你的补充开始讨论。",
	rounds: "设定的轮数讨论完了：可以再讨论几轮，或者请一位来总结。",
	stopped: "已停止：可以接着讨论，或者请一位来总结。",
	waiting: "等你安排：点上方的参与者请 Ta 发言，或者让大家各说一次。",
	error:
		"上一次发言出错，讨论已暂停：可以点那条发言下的「重试」，或者请别人接着说。",
	restart: "主机重启过，讨论已暂停，点继续就能接着讨论。",
	summary: "总结写好了，还可以接着讨论。",
	converged:
		"分歧清单里的议题都已一致，或者这一轮大家都没有新观点了：可以请一位来总结，也可以继续讨论。",
};

const messageOf = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

const toastError = (error: unknown) => toast.error(messageOf(error));

/** Runs an action and turns any failure into a toast. */
function act(fn: () => unknown) {
	try {
		const result = fn();
		if (result instanceof Promise)
			result.catch((error) => toast.error(messageOf(error)));
	} catch (error) {
		toast.error(messageOf(error));
	}
}

function copy(text: string, what: string) {
	navigator.clipboard
		.writeText(text)
		.then(() => toast.success(`已复制${what}`))
		.catch(() => toast.error("复制失败"));
}

function relativeTime(ms: number): string {
	const s = (Date.now() - ms) / 1000;
	if (s < 60) return "刚刚";
	if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
	if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
	return new Date(ms).toLocaleDateString("zh-CN", {
		month: "numeric",
		day: "numeric",
	});
}

const lastActivity = (room: Room & { lastActivityAt?: number }) =>
	room.lastActivityAt ?? room.messages.at(-1)?.createdAt ?? room.createdAt;

const agentText = (m: Pick<RoomMember, "agentLabel" | "modelLabel">) =>
	m.modelLabel ? `${m.agentLabel} · ${m.modelLabel}` : m.agentLabel;

// ------------------------------------------------------------------ hosts & agents

interface ParticipantAgent {
	id: string;
	label: string;
	harness: string;
	presetId?: string;
	launchPresetId?: string;
}

/** Agents on that host that can sit in a room (have a read-only way to run). */
function useParticipantAgents(hostUrl: string | null) {
	const { agents, isFetched } = useAgentChoices(hostUrl);
	const supported = useMemo<ParticipantAgent[]>(
		() =>
			agents.flatMap((agent) => {
				const harness = acpHarnessForPreset(
					agent.launchPresetId ?? agent.presetId,
				);
				return harness && harness in FULL_ACCESS_MODE
					? [{ ...agent, harness }]
					: [];
			}),
		[agents],
	);
	const catalogs = useAgentModelCatalog(hostUrl, supported, "chat");
	const loadKey = `${hostUrl}|${supported.map((a) => a.id).join(",")}`;
	const catalogsRef = useRef(catalogs);
	catalogsRef.current = catalogs;
	// biome-ignore lint/correctness/useExhaustiveDependencies: loadKey stands for hostUrl and the agent ids
	useEffect(() => {
		for (const agent of supported) catalogsRef.current[agent.id]?.load();
	}, [loadKey]);
	const display = useModelDisplay();
	const modelsOf = (agentId: string) => {
		const agent = supported.find((a) => a.id === agentId);
		return displayModels(
			display,
			agent?.launchPresetId ?? agent?.presetId,
			catalogs[agentId]?.models ?? [],
		);
	};
	return { agents: supported, isFetched, modelsOf };
}

// ------------------------------------------------------------------ small pieces

function Avatar({
	member,
	size = 24,
	speaking = false,
}: {
	member: Pick<RoomMember, "nickname" | "color">;
	size?: number;
	speaking?: boolean;
}) {
	return (
		<span
			className={cn(
				"relative inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white",
				COLORS[member.color % COLORS.length],
				speaking && "ring-2 ring-primary ring-offset-2 ring-offset-background",
			)}
			style={{ width: size, height: size, fontSize: size * 0.45 }}
			aria-hidden
		>
			{[...member.nickname][0]}
			{speaking && (
				<span className="absolute inset-0 animate-ping rounded-full bg-primary/30" />
			)}
		</span>
	);
}

function StatusBadge({ room }: { room: Room }) {
	const live = isLive(room);
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px]",
				live ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground",
			)}
		>
			{live && (
				<SpinningIcon icon={LuLoaderCircle} className="size-3 animate-spin" />
			)}
			{room.status === "running" && needsResearch(room)
				? "调研中"
				: STATUS_LABEL[room.status]}
			{room.mode === "random" && room.round > 0 && ` · 第 ${room.round} 轮`}
		</span>
	);
}

function ConfirmDialog({
	open,
	onOpenChange,
	title,
	description,
	confirmLabel,
	onConfirm,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: string;
	confirmLabel: string;
	onConfirm: () => void;
}) {
	return (
		<AlertDialog open={open} onOpenChange={onOpenChange}>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{title}</AlertDialogTitle>
					<AlertDialogDescription>{description}</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>取消</AlertDialogCancel>
					<AlertDialogAction
						className="bg-destructive text-white hover:bg-destructive/90"
						onClick={onConfirm}
					>
						{confirmLabel}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

/** One text field in a dialog; `onSubmit` throws to show why the value won't do. */
function TextDialog({
	open,
	onOpenChange,
	title,
	description,
	initial,
	maxLength,
	multiline = false,
	onSubmit,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description?: string;
	initial: string;
	maxLength?: number;
	multiline?: boolean;
	onSubmit: (value: string) => void;
}) {
	const [value, setValue] = useState(initial);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		if (open) {
			setValue(initial);
			setError(null);
		}
	}, [open, initial]);
	const submit = () => {
		try {
			onSubmit(value);
			onOpenChange(false);
		} catch (e) {
			setError(messageOf(e));
		}
	};
	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
		if (multiline && !(e.metaKey || e.ctrlKey)) return;
		e.preventDefault();
		submit();
	};
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className={multiline ? "sm:max-w-2xl" : "sm:max-w-md"}>
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					{description && <DialogDescription>{description}</DialogDescription>}
				</DialogHeader>
				{multiline ? (
					<Textarea
						autoFocus
						value={value}
						maxLength={maxLength}
						onChange={(e) => setValue(e.target.value)}
						onKeyDown={onKeyDown}
						className="max-h-[55vh] min-h-24 overflow-y-auto break-words"
					/>
				) : (
					<Input
						autoFocus
						value={value}
						maxLength={maxLength}
						onChange={(e) => setValue(e.target.value)}
						onKeyDown={onKeyDown}
					/>
				)}
				{error && <p className="text-destructive text-sm">{error}</p>}
				<DialogFooter>
					<Button variant="ghost" onClick={() => onOpenChange(false)}>
						取消
					</Button>
					<Button onClick={submit} disabled={!value.trim()}>
						保存
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** An agent and its model, side by side. */
function AgentPicker({
	agents,
	modelsOf,
	agentId,
	modelId,
	onChange,
}: {
	agents: ParticipantAgent[];
	modelsOf: ReturnType<typeof useParticipantAgents>["modelsOf"];
	agentId: string;
	modelId: string | null;
	onChange: (agentId: string, modelId: string | null) => void;
}) {
	return (
		<div className="flex min-w-0 flex-1 gap-2">
			<Select value={agentId} onValueChange={(id) => onChange(id, null)}>
				<SelectTrigger className="h-9 w-36 shrink-0" aria-label="Agent">
					<SelectValue placeholder="选择 agent" />
				</SelectTrigger>
				<SelectContent>
					{agents.map((a) => (
						<SelectItem key={a.id} value={a.id}>
							{a.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<AgentModelSelect
				models={modelsOf(agentId)}
				value={modelId}
				onValueChange={(m) => onChange(agentId, m)}
				defaultLabel="默认模型"
				disabled={!agentId}
				triggerClassName="min-w-0 flex-1 justify-between"
			/>
		</div>
	);
}

function toNewMember(
	agents: ParticipantAgent[],
	modelsOf: ReturnType<typeof useParticipantAgents>["modelsOf"],
	draft: { nickname: string; agentId: string; modelId: string | null },
): NewMember {
	const agent = agents.find((a) => a.id === draft.agentId);
	if (!agent) throw new Error("请给每位参与者选一个 agent");
	return {
		nickname: draft.nickname,
		agentId: agent.id,
		agentLabel: agent.label,
		harness: agent.harness,
		modelId: draft.modelId,
		modelLabel:
			modelsOf(agent.id).find((m) => m.id === draft.modelId)?.label ?? null,
	};
}

// ------------------------------------------------------------------ new room

interface MemberDraft {
	key: string;
	nickname: string;
	agentId: string;
	modelId: string | null;
}

interface RoomDraft {
	topic: string;
	workspaceId: string;
	mode: RoomMode;
	turnOrder: TurnOrder;
	rounds: number;
	researchFirst: boolean;
	members: MemberDraft[];
}

function readDraft(): RoomDraft | null {
	try {
		const raw = localStorage.getItem(DRAFT_KEY);
		return raw ? (JSON.parse(raw) as RoomDraft) : null;
	} catch {
		return null;
	}
}

/**
 * Who sits in a new room: the latest discussion's line-up when this host
 * has those agents, else one participant per available agent.
 */
function defaultMembers(
	agents: ParticipantAgent[],
	latest: Room | undefined,
): MemberDraft[] {
	const known = new Set(agents.map((a) => a.id));
	const again = latest
		? activeMembers(latest).filter((m) => known.has(m.agentId))
		: [];
	if (again.length >= MIN_MEMBERS)
		return again.map((m) => ({
			key: crypto.randomUUID(),
			nickname: m.nickname,
			agentId: m.agentId,
			modelId: m.modelId,
		}));
	const taken: string[] = [];
	const picks =
		agents.length >= MIN_MEMBERS ? agents.slice(0, 3) : [agents[0], agents[0]];
	return picks.flatMap((agent) => {
		if (!agent) return [];
		const nickname = pickNickname(taken);
		taken.push(nickname);
		return [
			{ key: crypto.randomUUID(), nickname, agentId: agent.id, modelId: null },
		];
	});
}

function NewRoomDialog({
	open,
	onOpenChange,
	onCreated,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onCreated: (id: string) => void;
}) {
	const resolveHost = useHostUrlResolver();
	const { workspaces } = useHostWorkspaces();
	const { projects } = useHostProjects();
	const choices = useMemo(() => {
		const projectName = new Map(projects.map((p) => [p.id, p.name]));
		return workspaces
			.filter((w) => !w.archivedAt)
			.sort((a, b) => (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0))
			.map((w) => ({
				workspace: w,
				label: `${(w.projectId && projectName.get(w.projectId)) || "未归属项目"} / ${w.name}`,
			}));
	}, [workspaces, projects]);

	const [topic, setTopic] = useState("");
	const [workspaceId, setWorkspaceId] = useState<string>(
		() => localStorage.getItem(WORKSPACE_KEY) ?? "",
	);
	const chosen =
		choices.find((c) => c.workspace.id === workspaceId) ?? choices[0];
	const hostUrl = chosen ? resolveHost(chosen.workspace) : null;
	const { agents, isFetched, modelsOf } = useParticipantAgents(
		open ? hostUrl : null,
	);
	const [mode, setMode] = useState<RoomMode>("random");
	const [turnOrder, setTurnOrder] = useState<TurnOrder>("parallel");
	const [rounds, setRounds] = useState(3);
	const [researchFirst, setResearchFirst] = useState(true);
	const [members, setMembers] = useState<MemberDraft[]>([]);

	const rooms = useRoomsStore((st) => st.rooms);
	const latest = useMemo(
		() =>
			Object.values(rooms).reduce<Room | undefined>(
				(a, b) => (!a || b.createdAt > a.createdAt ? b : a),
				undefined,
			),
		[rooms],
	);
	// Opening picks up the form where it was left.
	useEffect(() => {
		if (!open) return;
		const draft = readDraft();
		setTopic(draft?.topic ?? "");
		setMembers(draft?.members ?? []);
		if (draft) {
			if (draft.workspaceId) setWorkspaceId(draft.workspaceId);
			setMode(draft.mode);
			setTurnOrder(draft.turnOrder);
			setRounds(draft.rounds);
			setResearchFirst(draft.researchFirst);
		}
	}, [open]);
	// Participants default once the host's agents are known.
	useEffect(() => {
		if (!open || agents.length === 0) return;
		setMembers((current) =>
			current.length > 0 &&
			current.every((m) => agents.some((a) => a.id === m.agentId))
				? current
				: defaultMembers(agents, latest),
		);
	}, [open, agents, latest]);
	useEffect(() => {
		if (!open) return;
		const draft: RoomDraft = {
			topic,
			workspaceId,
			mode,
			turnOrder,
			rounds,
			researchFirst,
			members,
		};
		localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
	}, [
		open,
		topic,
		workspaceId,
		mode,
		turnOrder,
		rounds,
		researchFirst,
		members,
	]);
	const clearDraft = () => {
		localStorage.removeItem(DRAFT_KEY);
		setTopic("");
		setMembers(agents.length > 0 ? defaultMembers(agents, latest) : []);
	};

	const nicknameErrors = members.map((m, i) => {
		try {
			checkNickname(
				m.nickname,
				members.slice(0, i).map((x) => x.nickname.replace(/\s+/g, "")),
			);
			return null;
		} catch (e) {
			return messageOf(e);
		}
	});
	const blocker = !chosen
		? "还没有工作区。先建一个工作区，参与者会在里面查代码、跑脚本。"
		: !hostUrl
			? "连不上这个工作区所在的主机。"
			: isFetched && agents.length === 0
				? "这台主机上没有能参加讨论的 agent（需要 Claude、Codex、Pi 或 Paradev Agent）。"
				: null;
	const canSubmit =
		!blocker &&
		topic.trim().length > 0 &&
		members.length >= MIN_MEMBERS &&
		nicknameErrors.every((e) => e === null) &&
		members.every((m) => m.agentId);

	const submit = (start: boolean) => {
		if (!canSubmit || !chosen) return;
		act(async () => {
			if (!hostUrl) throw new Error("连不上这个工作区所在的主机");
			const id = await createRoom(
				hostUrl,
				{
					topic,
					workspaceId: chosen.workspace.id,
					hostId: chosen.workspace.hostId,
					organizationId: chosen.workspace.organizationId,
					workspaceLabel: chosen.label,
					mode,
					turnOrder,
					roundsTarget: rounds,
					researchFirst,
					members: members.map((m) => toNewMember(agents, modelsOf, m)),
				},
				start,
			);
			localStorage.setItem(WORKSPACE_KEY, chosen.workspace.id);
			localStorage.removeItem(DRAFT_KEY);
			onCreated(id);
			onOpenChange(false);
		});
	};
	const updateMember = (key: string, fields: Partial<MemberDraft>) =>
		setMembers((ms) =>
			ms.map((m) => (m.key === key ? { ...m, ...fields } : m)),
		);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
				onKeyDown={(e) => {
					if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
						e.preventDefault();
						submit(mode === "random");
					}
				}}
			>
				<DialogHeader>
					<DialogTitle>新建讨论</DialogTitle>
					<DialogDescription>
						选几个模型围绕一个话题讨论，你是主持人。参与者只用昵称互相称呼，在工作区里有完整权限，可以自己查代码、跑脚本找数据。
					</DialogDescription>
				</DialogHeader>
				<div className="space-y-4">
					<div className="space-y-1.5">
						<Label htmlFor="room-topic">话题</Label>
						<Textarea
							id="room-topic"
							autoFocus
							className="max-h-[40vh] min-h-20 overflow-y-auto break-words"
							placeholder="例如：登录模块要不要从 session 改成 JWT？结合现有代码说说利弊"
							value={topic}
							onChange={(e) => setTopic(e.target.value)}
						/>
						<p className="text-muted-foreground text-xs">
							可以写成完整的背景说明；第一行会作为讨论标题显示在列表里。关掉弹窗不会丢，下次打开还在。
						</p>
					</div>
					<div className="grid gap-4 sm:grid-cols-2">
						<div className="space-y-1.5">
							<Label>工作区（参与者在这里有完整权限）</Label>
							<Select
								value={chosen?.workspace.id ?? ""}
								onValueChange={setWorkspaceId}
								disabled={choices.length === 0}
							>
								<SelectTrigger className="w-full">
									<SelectValue placeholder="选择工作区" />
								</SelectTrigger>
								<SelectContent>
									{choices.map((c) => (
										<SelectItem key={c.workspace.id} value={c.workspace.id}>
											{c.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1.5">
							<Label>发言方式</Label>
							<div className="flex items-center gap-3">
								<ToggleGroup
									type="single"
									variant="outline"
									value={mode}
									onValueChange={(v) => v && setMode(v as RoomMode)}
								>
									<ToggleGroupItem value="random" className="px-3">
										随机发言
									</ToggleGroupItem>
									<ToggleGroupItem value="manual" className="px-3">
										我来指定
									</ToggleGroupItem>
								</ToggleGroup>
								{mode === "random" && (
									<span className="flex items-center gap-1.5 text-muted-foreground text-sm">
										讨论
										<Input
											aria-label="讨论几轮后暂停"
											type="number"
											min={1}
											max={20}
											value={rounds}
											onChange={(e) =>
												setRounds(
													Math.max(
														1,
														Math.min(20, Number(e.target.value) || 1),
													),
												)
											}
											className="h-8 w-16"
										/>
										轮后暂停
									</span>
								)}
							</div>
							{mode === "random" && (
								<ToggleGroup
									type="single"
									variant="outline"
									size="sm"
									value={turnOrder}
									onValueChange={(v) => v && setTurnOrder(v as TurnOrder)}
									aria-label="每轮怎么发言"
								>
									<ToggleGroupItem value="parallel" className="px-3 text-xs">
										{ORDER_LABEL.parallel}（推荐）
									</ToggleGroupItem>
									<ToggleGroupItem value="sequential" className="px-3 text-xs">
										{ORDER_LABEL.sequential}
									</ToggleGroupItem>
								</ToggleGroup>
							)}
							<p className="text-muted-foreground text-xs">
								{mode === "random"
									? `${ORDER_HINT[turnOrder]}。每次发言最后会对分歧清单里的议题表态；议题都一致了，或者到了设定轮数，就暂停，由你决定继续还是总结。`
									: "由你点名请谁发言，或者让大家各说一次。"}
							</p>
							<div className="flex items-start gap-2 pt-1">
								<Switch
									id="room-research"
									checked={researchFirst}
									onCheckedChange={setResearchFirst}
									className="mt-0.5"
								/>
								<Label
									htmlFor="room-research"
									className="block font-normal text-muted-foreground text-xs leading-relaxed"
								>
									<span className="font-medium text-foreground">
										先调研再讨论
									</span>
									：开始前每人同时独立查看工作区里的代码和资料，各写一份调研简报（事实和出处、缺什么信息、初步判断）。大家拿到所有人的简报后再开始讨论；有人问你问题时会先暂停，等你补充。
								</Label>
							</div>
						</div>
					</div>
					<div className="space-y-2">
						<div className="flex items-center justify-between">
							<Label>
								参与者（{members.length} / {MAX_MEMBERS}）
							</Label>
							<Button
								variant="ghost"
								size="sm"
								disabled={members.length >= MAX_MEMBERS || agents.length === 0}
								onClick={() =>
									setMembers((ms) => [
										...ms,
										{
											key: crypto.randomUUID(),
											nickname: pickNickname(ms.map((m) => m.nickname)),
											agentId: agents[ms.length % agents.length]?.id ?? "",
											modelId: null,
										},
									])
								}
							>
								<LuPlus className="size-4" /> 添加参与者
							</Button>
						</div>
						{!isFetched && hostUrl && (
							<p className="flex items-center gap-2 text-muted-foreground text-sm">
								<SpinningIcon
									icon={LuLoaderCircle}
									className="size-4 animate-spin"
								/>{" "}
								正在读取可用的 agent…
							</p>
						)}
						{members.map((m, i) => (
							<div key={m.key} className="space-y-1">
								<div className="flex items-center gap-2">
									<Avatar member={{ nickname: m.nickname || "?", color: i }} />
									<Input
										aria-label="昵称"
										className="h-9 w-28 shrink-0"
										maxLength={12}
										value={m.nickname}
										onChange={(e) =>
											updateMember(m.key, { nickname: e.target.value })
										}
									/>
									<AgentPicker
										agents={agents}
										modelsOf={modelsOf}
										agentId={m.agentId}
										modelId={m.modelId}
										onChange={(agentId, modelId) =>
											updateMember(m.key, { agentId, modelId })
										}
									/>
									<Button
										variant="ghost"
										size="icon"
										className="size-9 shrink-0"
										aria-label={`移除「${m.nickname}」`}
										title={
											members.length <= MIN_MEMBERS
												? `至少要 ${MIN_MEMBERS} 位参与者`
												: "移除"
										}
										disabled={members.length <= MIN_MEMBERS}
										onClick={() =>
											setMembers((ms) => ms.filter((x) => x.key !== m.key))
										}
									>
										<LuX className="size-4" />
									</Button>
								</div>
								{nicknameErrors[i] && (
									<p className="pl-8 text-destructive text-xs">
										{nicknameErrors[i]}
									</p>
								)}
							</div>
						))}
						<p className="text-muted-foreground text-xs">
							默认沿用最近一次讨论的参与者。同一个模型可以出现多次，用不同昵称。发给模型的内容里只出现昵称，不出现模型名。
						</p>
					</div>
					{blocker && <p className="text-destructive text-sm">{blocker}</p>}
				</div>
				<DialogFooter className="items-center">
					<span className="mr-auto hidden items-center gap-3 text-muted-foreground text-xs sm:flex">
						⌘/Ctrl + Enter {mode === "random" ? "创建并开始" : "创建"}
						{topic.trim() && (
							<button
								type="button"
								className="underline-offset-2 hover:text-foreground hover:underline"
								onClick={clearDraft}
								title="话题清空，参与者回到默认"
							>
								清空
							</button>
						)}
					</span>
					<Button variant="ghost" onClick={() => onOpenChange(false)}>
						取消
					</Button>
					{mode === "random" && (
						<Button
							variant="outline"
							disabled={!canSubmit}
							onClick={() => submit(false)}
						>
							只创建
						</Button>
					)}
					<Button
						disabled={!canSubmit}
						onClick={() => submit(mode === "random")}
					>
						{mode === "random" && <LuPlay className="size-4" />}
						{mode === "random" ? "创建并开始" : "创建"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function AddMemberDialog({
	room,
	open,
	onOpenChange,
}: {
	room: Room;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const resolveHost = useHostUrlResolver();
	const { agents, isFetched, modelsOf } = useParticipantAgents(
		open ? resolveHost(room) : null,
	);
	const [nickname, setNickname] = useState("");
	const [agentId, setAgentId] = useState("");
	const [modelId, setModelId] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		if (!open) return;
		setNickname(pickNickname(room.members.map((m) => m.nickname)));
		setError(null);
		setModelId(null);
	}, [open, room.members]);
	useEffect(() => {
		if (open && !agents.some((a) => a.id === agentId))
			setAgentId(agents[0]?.id ?? "");
	}, [open, agents, agentId]);
	const submit = () => {
		try {
			void addMember(
				room.id,
				toNewMember(agents, modelsOf, { nickname, agentId, modelId }),
			).catch(toastError);
			onOpenChange(false);
		} catch (e) {
			setError(messageOf(e));
		}
	};
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>添加参与者</DialogTitle>
					<DialogDescription>
						新加入的参与者第一次发言时，会收到到目前为止的完整讨论记录。
					</DialogDescription>
				</DialogHeader>
				<div className="space-y-3">
					<div className="space-y-1.5">
						<Label htmlFor="new-member-nickname">昵称</Label>
						<Input
							id="new-member-nickname"
							autoFocus
							maxLength={12}
							value={nickname}
							onChange={(e) => setNickname(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter" && !e.nativeEvent.isComposing) submit();
							}}
						/>
					</div>
					<div className="space-y-1.5">
						<Label>模型</Label>
						{!isFetched ? (
							<p className="flex items-center gap-2 text-muted-foreground text-sm">
								<SpinningIcon
									icon={LuLoaderCircle}
									className="size-4 animate-spin"
								/>{" "}
								正在读取可用的 agent…
							</p>
						) : agents.length === 0 ? (
							<p className="text-destructive text-sm">
								这台主机上没有能参加讨论的 agent。
							</p>
						) : (
							<>
								<AgentPicker
									agents={agents}
									modelsOf={modelsOf}
									agentId={agentId}
									modelId={modelId}
									onChange={(a, m) => {
										setAgentId(a);
										setModelId(m);
									}}
								/>
							</>
						)}
					</div>
					{error && <p className="text-destructive text-sm">{error}</p>}
				</div>
				<DialogFooter>
					<Button variant="ghost" onClick={() => onOpenChange(false)}>
						取消
					</Button>
					<Button onClick={submit} disabled={!nickname.trim() || !agentId}>
						加入讨论
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

// ------------------------------------------------------------------ transcript

function MessageView({
	message,
	member,
	canRetry,
	onRetry,
	onOpenChat,
}: {
	message: RoomMessage;
	member?: RoomMember;
	canRetry: boolean;
	onRetry: () => void;
	/** Jumps to this participant's own chat in the workspace. */
	onOpenChat?: () => void;
}) {
	const streaming = message.status === "streaming";
	if (message.role === "round")
		return (
			<div className="my-1 flex items-center gap-3 text-muted-foreground text-xs">
				<div className="h-px flex-1 bg-border" />
				{message.text}
				<div className="h-px flex-1 bg-border" />
			</div>
		);
	if (message.role === "system")
		return (
			<p className="text-center text-muted-foreground text-xs">
				{message.text}
			</p>
		);
	if (message.role === "user")
		return (
			<div className="flex flex-col items-end">
				<span className="mb-0.5 text-muted-foreground text-xs">
					{MODERATOR}（我）
				</span>
				<div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-primary/10 px-4 py-2 text-sm leading-relaxed">
					{message.text}
				</div>
			</div>
		);
	if (message.role === "summary")
		return (
			<div className="rounded-lg border border-primary/40 bg-primary/5 p-4">
				<div className="mb-2 flex items-center gap-2 text-sm">
					<LuFileText className="size-4 text-primary" />
					<span className="font-medium">讨论总结</span>
					<span className="text-muted-foreground">
						由「{message.label}」整理
					</span>
					{streaming && (
						<SpinningIcon
							icon={LuLoaderCircle}
							className="size-3.5 animate-spin text-muted-foreground"
						/>
					)}
					{message.status === "done" && (
						<Button
							variant="ghost"
							size="sm"
							className="ml-auto h-7"
							onClick={() => copy(message.text, "总结")}
						>
							<LuCopy className="size-3.5" /> 复制
						</Button>
					)}
				</div>
				{message.text ? (
					<CommentBody body={message.text} />
				) : (
					streaming && (
						<p className="text-muted-foreground text-sm">正在通读讨论记录…</p>
					)
				)}
				{message.error && (
					<p className="mt-2 text-destructive text-sm">⚠️ {message.error}</p>
				)}
			</div>
		);
	const who = member ?? { nickname: message.label ?? "?", color: 0 };
	return (
		<div className="group flex gap-3">
			{onOpenChat && member?.sessionId ? (
				<button
					type="button"
					className="h-fit shrink-0 rounded-full transition-opacity hover:opacity-80"
					title={`打开「${who.nickname}」在工作区里的会话`}
					aria-label={`打开「${who.nickname}」的会话`}
					onClick={onOpenChat}
				>
					<Avatar member={who} size={30} speaking={streaming} />
				</button>
			) : (
				<Avatar member={who} size={30} speaking={streaming} />
			)}
			<div className="min-w-0 flex-1">
				<div className="mb-0.5 flex items-center gap-2 text-sm">
					<span className="font-medium">{message.label ?? who.nickname}</span>
					{member && (
						<span className="truncate text-muted-foreground text-xs">
							{agentText(member)}
						</span>
					)}
					{message.kind === "research" && (
						<span className="shrink-0 rounded bg-primary/10 px-1.5 py-px text-primary text-xs">
							调研简报
						</span>
					)}
					{message.status === "interrupted" && (
						<span className="text-amber-600 text-xs dark:text-amber-400">
							发言被打断
						</span>
					)}
					{message.status === "done" && moderatorExcerpt(message.text) && (
						<span className="flex shrink-0 items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-px text-amber-700 text-xs dark:text-amber-300">
							<LuMessageCircleQuestion className="size-3" />
							提到了你
						</span>
					)}
					{message.status === "done" && message.text && (
						<button
							type="button"
							className="ml-auto text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
							title="复制这条发言"
							aria-label="复制这条发言"
							onClick={() => copy(message.text, "发言")}
						>
							<LuCopy className="size-3.5" />
						</button>
					)}
				</div>
				{message.text ? (
					<CommentBody body={message.text} />
				) : (
					streaming &&
					!message.activity && (
						<p className="text-muted-foreground text-sm">
							{message.kind === "research" ? "调研中…" : "思考中…"}
						</p>
					)
				)}
				{message.stances && message.stances.length > 0 && (
					<StanceChips lines={message.stances} />
				)}
				{streaming && message.activity && (
					<p className="mt-1 flex items-center gap-1.5 truncate text-muted-foreground text-xs italic">
						<SpinningIcon
							icon={LuLoaderCircle}
							className="size-3 shrink-0 animate-spin"
						/>
						{message.activity}
					</p>
				)}
				{message.error && (
					<div className="mt-1 flex items-center gap-2 text-destructive text-sm">
						<span className="min-w-0 break-words">⚠️ {message.error}</span>
						{canRetry && member && !member.removed && (
							<Button
								variant="outline"
								size="sm"
								className="h-7 shrink-0"
								onClick={onRetry}
							>
								<LuRotateCcw className="size-3.5" /> 重试
							</Button>
						)}
					</div>
				)}
			</div>
		</div>
	);
}

// ------------------------------------------------------------------ one room

function RoomDetail({ room }: { room: Room }) {
	const openChats = useOpenRoomChats();
	const live = useRoomsStore((s) => s.live[room.id]);
	const queue = live?.queue ?? [];
	const speaking = live?.speaking ?? [];
	const members = activeMembers(room);
	const byId = useMemo(
		() => new Map(room.members.map((m) => [m.id, m])),
		[room.members],
	);
	const busy = isLive(room);
	const spoke = room.messages.some(
		(m) => m.role === "member" && m.status !== "streaming" && m.text.trim(),
	);
	const speakingNames = speaking
		.map((memberId) => `「${byId.get(memberId)?.nickname ?? "?"}」`)
		.join("");
	const researching = room.messages.some(
		(m) => m.kind === "research" && m.status === "streaming",
	);

	const [text, setText] = useState("");
	const [renamingTopic, setRenamingTopic] = useState(false);
	const [showTopic, setShowTopic] = useState(false);
	const [renaming, setRenaming] = useState<RoomMember | null>(null);
	const [removing, setRemoving] = useState<RoomMember | null>(null);
	const [adding, setAdding] = useState(false);
	const [deleting, setDeleting] = useState(false);

	const scrollRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const atBottomRef = useRef(true);
	const [atBottom, setAtBottom] = useState(true);
	const [unseen, setUnseen] = useState(false);
	const last = room.messages.at(-1);
	const contentKey = `${room.messages.length}:${last?.text.length ?? 0}:${last?.status}:${last?.activity ?? ""}`;
	// Follow new text only while the reader is at the bottom; otherwise offer a jump.
	// biome-ignore lint/correctness/useExhaustiveDependencies: contentKey is what changes when there is more to show
	useLayoutEffect(() => {
		const el = scrollRef.current;
		if (!el) return;
		if (atBottomRef.current) el.scrollTop = el.scrollHeight;
		else setUnseen(true);
	}, [contentKey]);
	const jumpToLatest = () => {
		const el = scrollRef.current;
		if (!el) return;
		atBottomRef.current = true;
		setAtBottom(true);
		setUnseen(false);
		el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
	};

	const send = () => {
		const t = text.trim();
		if (!t) return;
		atBottomRef.current = true;
		act(() => postMessage(room.id, t));
		setText("");
	};
	const mention = (m: RoomMember) => {
		setText((t) => (t.includes(`@${m.nickname}`) ? t : `@${m.nickname} ${t}`));
		inputRef.current?.focus();
	};
	const lastFailed = [...room.messages]
		.reverse()
		.find((m) => m.role === "member");

	// biome-ignore lint/correctness/useExhaustiveDependencies: resize when the text changes
	useLayoutEffect(() => {
		const el = inputRef.current;
		if (!el) return;
		el.style.height = "auto";
		el.style.height = `${Math.min(160, el.scrollHeight)}px`;
	}, [text]);

	const title = topicTitle(room.topic) || room.topic;
	const question = pendingQuestion(room);
	const hasMoreTopic = room.topic.trim() !== title;

	return (
		<div className="flex h-full min-h-0 min-w-0 flex-col">
			{/* header */}
			<div className="shrink-0 border-b px-4 py-3">
				<div className="flex items-start gap-3">
					<div className="min-w-0 flex-1">
						<div className="flex items-center gap-1.5">
							<h2 className="truncate font-medium text-base">{title}</h2>
							{hasMoreTopic && (
								<button
									type="button"
									className="flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-muted-foreground text-xs hover:bg-accent hover:text-foreground"
									aria-expanded={showTopic}
									onClick={() => setShowTopic((v) => !v)}
								>
									{showTopic ? "收起话题" : "完整话题"}
									<LuChevronDown
										className={cn(
											"size-3 transition-transform",
											showTopic && "rotate-180",
										)}
									/>
								</button>
							)}
							<button
								type="button"
								className="shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
								title="修改话题"
								aria-label="修改话题"
								onClick={() => setRenamingTopic(true)}
							>
								<LuPencil className="size-3.5" />
							</button>
						</div>
						<div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
							<StatusBadge room={room} />
							<span
								className="flex min-w-0 items-center gap-1"
								title="参与者在这个工作区里有完整权限"
							>
								<LuFolderGit2 className="size-3.5 shrink-0" />
								<span className="truncate">{room.workspaceLabel}</span>
							</span>
							{room.costUsd > 0 && <span>花费 ${room.costUsd.toFixed(2)}</span>}
						</div>
					</div>
					<ToggleGroup
						type="single"
						variant="outline"
						size="sm"
						value={room.mode}
						onValueChange={(v) =>
							v && act(() => updateRoom(room.id, { mode: v as RoomMode }))
						}
						aria-label="发言方式"
					>
						<ToggleGroupItem
							value="random"
							className="px-2.5 text-xs"
							title="每轮每人随机顺序各说一次"
						>
							{MODE_LABEL.random}
						</ToggleGroupItem>
						<ToggleGroupItem
							value="manual"
							className="px-2.5 text-xs"
							title="由你点名请谁发言"
						>
							{MODE_LABEL.manual}
						</ToggleGroupItem>
					</ToggleGroup>
					{room.mode === "random" && (
						<ToggleGroup
							type="single"
							variant="outline"
							size="sm"
							value={room.turnOrder ?? "sequential"}
							onValueChange={(v) =>
								v &&
								act(() => updateRoom(room.id, { turnOrder: v as TurnOrder }))
							}
							aria-label="每轮怎么发言"
						>
							{(["parallel", "sequential"] as const).map((order) => (
								<ToggleGroupItem
									key={order}
									value={order}
									className="px-2.5 text-xs"
									title={ORDER_HINT[order]}
								>
									{ORDER_LABEL[order]}
								</ToggleGroupItem>
							))}
						</ToggleGroup>
					)}
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button
								variant="ghost"
								size="icon"
								className="size-8"
								aria-label="更多操作"
							>
								<LuEllipsis className="size-4" />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							<DropdownMenuItem
								onSelect={() =>
									copy(transcriptMarkdown(room), "讨论记录（Markdown）")
								}
							>
								<LuCopy className="size-4" /> 复制讨论记录
							</DropdownMenuItem>
							<DropdownMenuItem onSelect={() => act(() => openChats(room))}>
								<LuColumns3 className="size-4" /> 在工作区里并排打开所有人的会话
							</DropdownMenuItem>
							<DropdownMenuSeparator />
							<DropdownMenuItem
								variant="destructive"
								onSelect={() => setDeleting(true)}
							>
								<LuTrash2 className="size-4" /> 删除这个讨论
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
				{showTopic && hasMoreTopic && (
					<div className="mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 px-3 py-2 text-muted-foreground text-xs leading-relaxed">
						{room.topic.trim()}
					</div>
				)}
				{/* members */}
				<div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-0.5">
					<LuUsers
						className="size-3.5 shrink-0 text-muted-foreground"
						aria-hidden
					/>
					{members.map((m) => {
						const position = queue.indexOf(m.id);
						const isSpeaking = speaking.includes(m.id);
						return (
							<DropdownMenu key={m.id}>
								<DropdownMenuTrigger asChild>
									<button
										type="button"
										className={cn(
											"flex shrink-0 items-center gap-1.5 rounded-full border py-0.5 pr-2.5 pl-0.5 text-sm transition-colors",
											isSpeaking
												? "border-primary/60 bg-primary/10"
												: "hover:bg-accent",
										)}
										title={`${m.nickname}（${agentText(m)}）`}
									>
										<Avatar member={m} size={22} speaking={isSpeaking} />
										{m.nickname}
										{position >= 0 && (
											<span className="text-primary text-xs">
												{position === 0 ? "下一个" : `第 ${position + 1} 个`}
											</span>
										)}
									</button>
								</DropdownMenuTrigger>
								<DropdownMenuContent align="start">
									<DropdownMenuLabel className="font-normal text-muted-foreground text-xs">
										{agentText(m)}
									</DropdownMenuLabel>
									<DropdownMenuItem
										disabled={room.status === "summarizing" || isSpeaking}
										onSelect={() => {
											atBottomRef.current = true;
											act(() => speakNow(room.id, m.id));
										}}
									>
										<LuPlay className="size-4" /> 请「{m.nickname}」发言
									</DropdownMenuItem>
									<DropdownMenuItem onSelect={() => mention(m)}>
										<span className="w-4 text-center">@</span> 在消息里点名
									</DropdownMenuItem>
									<DropdownMenuItem onSelect={() => setRenaming(m)}>
										<LuPencil className="size-4" /> 改昵称
									</DropdownMenuItem>
									<DropdownMenuItem
										disabled={!m.sessionId}
										onSelect={() => act(() => openChats(room, m.id))}
									>
										<LuColumns3 className="size-4" /> 打开 Ta 在工作区里的会话
									</DropdownMenuItem>
									<DropdownMenuSeparator />
									<DropdownMenuItem
										variant="destructive"
										disabled={members.length <= MIN_MEMBERS || isSpeaking}
										onSelect={() => setRemoving(m)}
									>
										<LuUserMinus className="size-4" />
										{members.length <= MIN_MEMBERS
											? `至少要留 ${MIN_MEMBERS} 位`
											: "移出讨论"}
									</DropdownMenuItem>
								</DropdownMenuContent>
							</DropdownMenu>
						);
					})}
					{members.length < MAX_MEMBERS && (
						<button
							type="button"
							className="flex shrink-0 items-center gap-1 rounded-full border border-dashed px-2.5 py-1 text-muted-foreground text-xs hover:text-foreground"
							onClick={() => setAdding(true)}
						>
							<LuUserPlus className="size-3.5" /> 添加
						</button>
					)}
				</div>
				<IssueList room={room} />
			</div>

			{/* transcript */}
			<div className="relative min-h-0 flex-1">
				<div
					ref={scrollRef}
					className="h-full overflow-y-auto"
					onScroll={(e) => {
						const el = e.currentTarget;
						const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
						atBottomRef.current = near;
						setAtBottom(near);
						if (near) setUnseen(false);
					}}
				>
					<div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-5">
						{room.messages.length === 0 && (
							<div className="py-12 text-center text-muted-foreground text-sm">
								{room.mode === "random"
									? room.turnOrder === "parallel"
										? "点下方「开始讨论」，每轮大家会同时发言。"
										: "点下方「开始讨论」，大家会按随机顺序轮流发言。"
									: "点上方的参与者请 Ta 先发言，或者让大家各说一次。"}
								<br />
								也可以先以主持人身份发一条消息，定个基调。
							</div>
						)}
						{room.messages.map((m) => (
							<MessageView
								key={m.id}
								message={m}
								member={m.memberId ? byId.get(m.memberId) : undefined}
								canRetry={!busy && m.id === lastFailed?.id}
								onRetry={() =>
									m.memberId &&
									act(() => retrySpeaker(room.id, m.memberId as string))
								}
								onOpenChat={
									m.memberId
										? () => act(() => openChats(room, m.memberId))
										: undefined
								}
							/>
						))}
					</div>
				</div>
				{!atBottom && (
					<button
						type="button"
						onClick={jumpToLatest}
						className="-translate-x-1/2 absolute bottom-3 left-1/2 flex items-center gap-1.5 rounded-full border bg-background px-3 py-1.5 text-xs shadow-md hover:bg-accent"
					>
						<LuArrowDown className="size-3.5" />
						{unseen ? "有新发言" : "回到最新"}
					</button>
				)}
			</div>

			{/* controls + composer */}
			<div className="shrink-0 border-t px-4 pt-2.5 pb-3">
				<div className="mx-auto max-w-3xl">
					<div className="mb-2 flex flex-wrap items-center gap-2">
						{busy ? (
							<>
								<span className="flex items-center gap-1.5 text-muted-foreground text-sm">
									<SpinningIcon
										icon={LuLoaderCircle}
										className="size-3.5 animate-spin"
									/>
									{room.status === "summarizing"
										? "正在写总结…"
										: speakingNames
											? `${speakingNames}正在${researching ? "调研" : "发言"}…`
											: "准备中…"}
								</span>
								<Button
									variant="outline"
									size="sm"
									className="ml-auto h-7 border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive"
									onClick={() => act(() => stopRoom(room.id))}
								>
									<LuSquare className="size-3" /> 停止
								</Button>
							</>
						) : (
							<>
								{room.mode === "random" ? (
									room.round === 0 && !spoke ? (
										<Button
											size="sm"
											className="h-7"
											onClick={() => act(() => startRounds(room.id))}
										>
											<LuPlay className="size-3.5" /> 开始讨论
										</Button>
									) : (
										<>
											<Button
												size="sm"
												className="h-7"
												onClick={() => act(() => startRounds(room.id, 1))}
											>
												<LuPlay className="size-3.5" /> 再讨论 1 轮
											</Button>
											<Button
												variant="outline"
												size="sm"
												className="h-7"
												onClick={() => act(() => startRounds(room.id, 3))}
											>
												再讨论 3 轮
											</Button>
										</>
									)
								) : (
									<Button
										variant="outline"
										size="sm"
										className="h-7"
										onClick={() => act(() => startRounds(room.id))}
									>
										<LuUsers className="size-3.5" /> 大家各说一次
									</Button>
								)}
								<DropdownMenu>
									<DropdownMenuTrigger asChild disabled={!spoke}>
										<Button
											variant="outline"
											size="sm"
											className="ml-auto h-7"
											title={spoke ? "选一位整理讨论结论" : "还没有人发言"}
										>
											<LuFileText className="size-3.5" /> 总结
										</Button>
									</DropdownMenuTrigger>
									<DropdownMenuContent align="end">
										<DropdownMenuLabel className="font-normal text-muted-foreground text-xs">
											请谁来总结？
										</DropdownMenuLabel>
										{members.map((m) => (
											<DropdownMenuItem
												key={m.id}
												onSelect={() => act(() => summarize(room.id, m.id))}
											>
												<Avatar member={m} size={18} />「{m.nickname}」
												<span className="ml-auto pl-3 text-muted-foreground text-xs">
													{agentText(m)}
												</span>
											</DropdownMenuItem>
										))}
									</DropdownMenuContent>
								</DropdownMenu>
							</>
						)}
					</div>
					{question && (
						<div className="mb-2 flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
							<LuMessageCircleQuestion className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
							<p className="min-w-0 break-words">
								<span className="font-medium">
									「{question.message.label}」在问你：
								</span>
								{question.excerpt}
								<span className="text-muted-foreground">
									（直接在下面回复，大家下次发言都会看到）
								</span>
							</p>
						</div>
					)}
					{!busy && room.status === "paused" && room.pauseReason && (
						<p className="mb-2 text-muted-foreground text-xs">
							{PAUSE_HINT[room.pauseReason]}
						</p>
					)}
					<div className="mb-1.5 flex flex-wrap gap-1">
						{members.map((m) => (
							<button
								key={m.id}
								type="button"
								className="rounded border px-1.5 py-px text-muted-foreground text-xs hover:border-foreground/30 hover:text-foreground"
								title={`点名「${m.nickname}」：发出后 Ta 会下一个回应你`}
								onClick={() => mention(m)}
							>
								@{m.nickname}
							</button>
						))}
					</div>
					<div className="flex items-end gap-2 rounded-xl border bg-background px-3 py-2 focus-within:border-primary/60">
						<textarea
							ref={inputRef}
							rows={1}
							aria-label="以主持人身份发言"
							className="max-h-40 min-h-6 flex-1 resize-none bg-transparent text-sm outline-none placeholder:text-muted-foreground"
							placeholder={
								busy
									? "插话：发出后会排在下一位发言者之前，@昵称 让 Ta 先回应…"
									: "以主持人身份发言，@昵称 可以点名…"
							}
							value={text}
							onChange={(e) => setText(e.target.value)}
							onKeyDown={(e) => {
								if (
									e.key === "Enter" &&
									!e.shiftKey &&
									!e.nativeEvent.isComposing
								) {
									e.preventDefault();
									send();
								}
							}}
						/>
						<Button
							size="icon"
							className="size-8 shrink-0"
							disabled={!text.trim()}
							onClick={send}
							title="发送（Enter，Shift+Enter 换行）"
							aria-label="发送"
						>
							<LuSend className="size-4" />
						</Button>
					</div>
				</div>
			</div>

			<TextDialog
				open={renamingTopic}
				onOpenChange={setRenamingTopic}
				title="修改话题"
				description="参与者会在下次发言时看到新的话题。"
				initial={room.topic}
				multiline
				onSubmit={(v) => {
					void updateRoom(room.id, { topic: v }).catch(toastError);
				}}
			/>
			<TextDialog
				open={renaming !== null}
				onOpenChange={(o) => !o && setRenaming(null)}
				title="改昵称"
				description="大家下次发言时会知道 Ta 改了名字。"
				initial={renaming?.nickname ?? ""}
				maxLength={12}
				onSubmit={(v) => {
					if (renaming)
						void renameMember(room.id, renaming.id, v).catch(toastError);
				}}
			/>
			<ConfirmDialog
				open={removing !== null}
				onOpenChange={(o) => !o && setRemoving(null)}
				title={`把「${removing?.nickname ?? ""}」移出讨论？`}
				description="Ta 之前的发言会保留，之后不再轮到 Ta 发言。"
				confirmLabel="移出"
				onConfirm={() =>
					removing && act(() => removeMember(room.id, removing.id))
				}
			/>
			<ConfirmDialog
				open={deleting}
				onOpenChange={setDeleting}
				title="删除这个讨论？"
				description="讨论记录会被删除，不能恢复。需要的话先用「复制讨论记录」留一份。"
				confirmLabel="删除"
				onConfirm={() => act(() => deleteRoom(room.id))}
			/>
			<AddMemberDialog room={room} open={adding} onOpenChange={setAdding} />
		</div>
	);
}

// ------------------------------------------------------------------ page

function RoomRow({
	room,
	active,
	onSelect,
}: {
	room: ListedRoom;
	active: boolean;
	onSelect: () => void;
}) {
	const last = [...room.messages]
		.reverse()
		.find((m) => m.role !== "round" && m.role !== "system" && m.text.trim());
	const preview = last
		? `${last.role === "user" ? MODERATOR : last.label}：${last.text.replace(/\s+/g, " ")}`
		: room.preview || "还没有发言";
	return (
		<button
			type="button"
			onClick={onSelect}
			aria-current={active || undefined}
			className={cn(
				"block w-full min-w-0 overflow-hidden rounded-md px-3 py-2.5 text-left transition-colors",
				active ? "bg-accent" : "hover:bg-accent/50",
			)}
		>
			<div className="flex items-center gap-2">
				<span className="min-w-0 flex-1 truncate font-medium text-sm">
					{topicTitle(room.topic)}
				</span>
				{(room.asking || pendingQuestion(room)) && (
					<span
						className="flex shrink-0 items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-700 dark:text-amber-300"
						title="有参与者在问你，进去回复一下"
					>
						<LuMessageCircleQuestion className="size-3" />
						在问你
					</span>
				)}
				<StatusBadge room={room} />
			</div>
			<div className="mt-1.5 flex items-center gap-2">
				<div className="-space-x-1.5 flex shrink-0">
					{activeMembers(room).map((m) => (
						<Avatar key={m.id} member={m} size={18} />
					))}
				</div>
				<span className="min-w-0 flex-1 truncate text-muted-foreground text-xs">
					{preview}
				</span>
				<span className="shrink-0 text-[11px] text-muted-foreground">
					{relativeTime(lastActivity(room))}
				</span>
			</div>
		</button>
	);
}

function Centered({ children }: { children: ReactNode }) {
	return (
		<div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground text-sm">
			{children}
		</div>
	);
}

export function DiscussionRoomPage() {
	const loaded = useRoomsStore((s) => s.loaded);
	const loadError = useRoomsStore((s) => s.loadError);
	const rooms = useRoomsStore((s) => s.rooms);
	useEffect(() => {
		useRoomsStore.setState({ pageOpen: true });
		return () => useRoomsStore.setState({ pageOpen: false });
	}, []);

	const list = useMemo(
		() =>
			Object.values(rooms).sort((a, b) => lastActivity(b) - lastActivity(a)),
		[rooms],
	);
	const [selectedId, setSelectedId] = useState<string | null>(() =>
		localStorage.getItem(SELECTED_KEY),
	);
	const [creating, setCreating] = useState(false);
	const selected =
		(selectedId && rooms[selectedId]) || (loaded ? list[0] : undefined);
	const shownId = selected?.id ?? selectedId;
	useEffect(() => {
		useRoomsStore.setState({ selectedId: shownId });
	}, [shownId]);
	useEffect(() => {
		if (selected) localStorage.setItem(SELECTED_KEY, selected.id);
	}, [selected]);

	return (
		<div className="flex h-full min-h-0 w-full min-w-0 flex-col">
			<ResizablePanelGroup
				direction="horizontal"
				autoSaveId="discussion-room-columns"
			>
				<ResizablePanel
					id="discussion-rooms-list"
					order={1}
					defaultSize={26}
					minSize={18}
					maxSize={40}
				>
					<aside className="flex h-full flex-col bg-card/30">
						<div className="flex items-center gap-2 border-b px-3 py-2.5">
							<LuMessagesSquare className="size-4 text-muted-foreground" />
							<h1 className="font-medium text-sm">讨论室</h1>
							<Button
								size="sm"
								className="ml-auto h-7"
								onClick={() => setCreating(true)}
							>
								<LuPlus className="size-3.5" /> 新建讨论
							</Button>
						</div>
						<div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-1.5">
							{!loaded ? (
								<p className="flex items-center gap-2 p-3 text-muted-foreground text-sm">
									<SpinningIcon
										icon={LuLoaderCircle}
										className="size-4 animate-spin"
									/>{" "}
									正在加载…
								</p>
							) : loadError ? (
								<div className="space-y-2 p-3 text-sm">
									<p className="text-destructive">
										讨论列表读取失败：{loadError}
									</p>
								</div>
							) : list.length === 0 ? (
								<p className="p-3 text-muted-foreground text-sm">
									还没有讨论。点「新建讨论」，挑 2～6 个模型开聊。
								</p>
							) : (
								list.map((r) => (
									<RoomRow
										key={r.id}
										room={r}
										active={r.id === selected?.id}
										onSelect={() => setSelectedId(r.id)}
									/>
								))
							)}
						</div>
					</aside>
				</ResizablePanel>
				<ResizableHandle
					hitAreaSize="large"
					title="拖动调整宽度"
					className="transition-colors data-[resize-handle-state=drag]:bg-primary/60 data-[resize-handle-state=hover]:bg-primary/40"
				/>
				<ResizablePanel id="discussion-rooms-detail" order={2} minSize={40}>
					{selected ? (
						<RoomDetail key={selected.id} room={selected} />
					) : loaded ? (
						<Centered>
							<LuMessagesSquare className="size-8" />
							<p>
								选几个不同的模型围绕一个话题讨论，你是主持人：可以随时插话、点名、停止，最后请一位来总结。
							</p>
							<Button onClick={() => setCreating(true)}>
								<LuPlus className="size-4" /> 新建讨论
							</Button>
						</Centered>
					) : (
						<Centered>
							<SpinningIcon
								icon={LuLoaderCircle}
								className="size-5 animate-spin"
							/>
						</Centered>
					)}
				</ResizablePanel>
			</ResizablePanelGroup>
			<NewRoomDialog
				open={creating}
				onOpenChange={setCreating}
				onCreated={setSelectedId}
			/>
		</div>
	);
}
