import { Button } from "@superset/ui/button";
import { Label } from "@superset/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@superset/ui/select";
import { toast } from "@superset/ui/sonner";
import { Textarea } from "@superset/ui/textarea";
import { useNavigate } from "@tanstack/react-router";
import {
	type KeyboardEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { LuLoaderCircle, LuPlus, LuSwords, LuX } from "react-icons/lu";
import { AgentModelSelect } from "renderer/components/AgentModelSelect";
import { useHostProjects } from "renderer/hooks/host-projects/useHostProjects";
import { resolveHostUrl } from "renderer/hooks/host-service/useHostTargetUrl";
import { useActiveOrganizationId } from "renderer/hooks/useActiveOrganizationId";
import { useAgentChoices } from "renderer/hooks/useAgentChoices";
import { useAgentModelCatalog } from "renderer/hooks/useAgentModelCatalog";
import { useRelayUrl } from "renderer/hooks/useRelayUrl";
import {
	agentLaunchPreset,
	useResolveOpenAsChat,
} from "renderer/hooks/useResolveOpenAsChat";
import { useSessionTabsStore } from "renderer/routes/_authenticated/_dashboard/stores/sessionTabsStore";
import { navigateToWorkspace } from "renderer/routes/_authenticated/_dashboard/utils/workspace-navigation";
import { useWorkspaceHostOptions } from "renderer/routes/_authenticated/components/DashboardNewWorkspaceModal/components/DashboardNewWorkspaceForm/components/DevicePicker/hooks/useWorkspaceHostOptions";
import { useLocalHostService } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider";
import { usePromptHistoryStore } from "renderer/stores/prompt-history";
import { useWorkspaceCreates } from "renderer/stores/workspace-creates";
import {
	battleTag,
	type ContenderChoice,
	contenderName,
	duplicateOf,
	MAX_CONTENDERS,
	MIN_CONTENDERS,
} from "./arenaLogic";

const SETUP_KEY = "paradev-arena-setup";
const NO_PROJECT = "__none__";

interface Contender extends ContenderChoice {
	key: string;
}

interface SavedSetup {
	hostId: string | null;
	projectId: string | null;
	contenders: ContenderChoice[];
}

function loadSetup(): SavedSetup {
	try {
		const raw = JSON.parse(localStorage.getItem(SETUP_KEY) ?? "null");
		return {
			hostId: typeof raw?.hostId === "string" ? raw.hostId : null,
			projectId: typeof raw?.projectId === "string" ? raw.projectId : null,
			contenders: Array.isArray(raw?.contenders)
				? raw.contenders
						.filter(
							(c: unknown): c is ContenderChoice =>
								typeof (c as ContenderChoice)?.agentId === "string",
						)
						.slice(0, MAX_CONTENDERS)
				: [],
		};
	} catch {
		return { hostId: null, projectId: null, contenders: [] };
	}
}

const withKey = (choice: ContenderChoice): Contender => ({
	...choice,
	key: crypto.randomUUID(),
});

/** Agents a host offers, with their model lists loaded. */
function useArenaAgents(hostUrl: string | null) {
	const { agents: all, isFetched } = useAgentChoices(hostUrl);
	const agents = useMemo(
		() => all.filter((agent) => agentLaunchPreset(agent) !== "mastracode"),
		[all],
	);
	const catalogs = useAgentModelCatalog(hostUrl, agents, "chat");
	const catalogsRef = useRef(catalogs);
	catalogsRef.current = catalogs;
	const loadKey = `${hostUrl}|${agents.map((agent) => agent.id).join(",")}`;
	// biome-ignore lint/correctness/useExhaustiveDependencies: loadKey stands for hostUrl and the agent ids
	useEffect(() => {
		for (const agent of agents) catalogsRef.current[agent.id]?.load();
	}, [loadKey]);
	const modelsOf = useCallback(
		(agentId: string) => catalogs[agentId]?.models ?? [],
		[catalogs],
	);
	return { agents, isFetched, modelsOf };
}

/**
 * One prompt, several models at once. Each contender gets its own session
 * (or worktree, inside a project) so they can't trip over each other; all
 * of them land in one sidebar group and open side by side as tabs.
 */
export function ModelArenaPage() {
	const navigate = useNavigate();
	const { submit } = useWorkspaceCreates();
	const resolveOpenAsChat = useResolveOpenAsChat();
	const { localHostId, currentDeviceName, otherHosts, activeHostUrl } =
		useWorkspaceHostOptions();
	const { machineId } = useLocalHostService();
	const organizationId = useActiveOrganizationId();
	const relayUrl = useRelayUrl();
	const { projects } = useHostProjects();
	const [saved] = useState(loadSetup);

	const [prompt, setPrompt] = useState("");
	const [hostChoice, setHostChoice] = useState(saved.hostId);
	const [projectChoice, setProjectChoice] = useState(saved.projectId);
	const [contenders, setContenders] = useState<Contender[]>(() =>
		saved.contenders.map(withKey),
	);
	const [isStarting, setIsStarting] = useState(false);

	const hostId =
		hostChoice &&
		(hostChoice === localHostId ||
			otherHosts.some((host) => host.id === hostChoice))
			? hostChoice
			: localHostId;
	const isLocal = hostId !== null && hostId === localHostId;
	const hostOnline = isLocal
		? activeHostUrl !== null
		: (otherHosts.find((host) => host.id === hostId)?.isOnline ?? false);
	const hostUrl =
		hostId && organizationId
			? resolveHostUrl({
					hostId,
					machineId,
					activeHostUrl,
					organizationId,
					relayUrl,
				})
			: null;
	const hostProjects = useMemo(
		() =>
			hostId
				? projects.filter((project) => project.hostIds.includes(hostId))
				: [],
		[projects, hostId],
	);
	const projectId =
		projectChoice &&
		hostProjects.some((project) => project.id === projectChoice)
			? projectChoice
			: null;

	const { agents, isFetched, modelsOf } = useArenaAgents(
		hostOnline ? hostUrl : null,
	);

	// First visit (or a host whose agents changed): one row per agent, two at least.
	useEffect(() => {
		if (agents.length === 0) return;
		setContenders((current) => {
			if (current.some((c) => agents.some((agent) => agent.id === c.agentId)))
				return current;
			const seeded = agents
				.slice(0, 3)
				.map((agent) => withKey({ agentId: agent.id, modelId: null }));
			while (seeded.length < MIN_CONTENDERS)
				seeded.push(withKey({ agentId: agents[0]?.id ?? "", modelId: null }));
			return seeded;
		});
	}, [agents]);

	const problems = contenders.flatMap((contender, index) => {
		if (!agents.some((agent) => agent.id === contender.agentId))
			return [`第 ${index + 1} 个：这台设备上没有这个 agent，请重新选`];
		const twin = duplicateOf(contenders, index);
		return twin === null
			? []
			: [`第 ${index + 1} 个和第 ${twin + 1} 个完全一样，换个模型才有得比`];
	});
	const blocker = !hostId
		? "还没有可用的设备"
		: !hostOnline
			? "这台设备现在连不上，换一台或稍后再试"
			: !isFetched
				? null
				: agents.length === 0
					? "这台设备上没有可用的 agent"
					: (problems[0] ?? null);
	const canStart =
		prompt.trim().length > 0 &&
		!blocker &&
		isFetched &&
		contenders.length >= MIN_CONTENDERS &&
		!isStarting;

	const update = (key: string, patch: Partial<ContenderChoice>) =>
		setContenders((list) =>
			list.map((c) => (c.key === key ? { ...c, ...patch } : c)),
		);

	const start = async () => {
		if (!canStart || !hostId) return;
		const text = prompt.trim();
		setIsStarting(true);
		try {
			const tag = battleTag(text, new Date());
			const ids: string[] = [];
			for (const contender of contenders) {
				const agent = agents.find((a) => a.id === contender.agentId);
				if (!agent) continue;
				const chat = await resolveOpenAsChat(agentLaunchPreset(agent));
				const modelLabel =
					modelsOf(agent.id).find((m) => m.id === contender.modelId)?.label ??
					null;
				const name = contenderName(agent.label, modelLabel);
				const id = crypto.randomUUID();
				const launch = {
					agent: agent.id,
					prompt: text,
					...(contender.modelId ? { model: contender.modelId } : {}),
					...(chat ? { surface: "chat" as const } : {}),
				};
				const { completed } = submit({
					hostId,
					snapshot: projectId
						? { id, projectId, name, agents: [launch], tags: [tag] }
						: { id, projectId: null, name, agents: [launch], tags: [tag] },
				});
				void completed.then((outcome) => {
					if (!outcome.ok) toast.error(`「${name}」没能启动：${outcome.error}`);
				});
				ids.push(id);
			}
			const [first] = ids;
			if (!first) return;
			usePromptHistoryStore.getState().recordPrompt(text);
			localStorage.setItem(
				SETUP_KEY,
				JSON.stringify({
					hostId,
					projectId,
					contenders: contenders.map(({ agentId, modelId }) => ({
						agentId,
						modelId,
					})),
				} satisfies SavedSetup),
			);
			useSessionTabsStore.getState().open(ids);
			setPrompt("");
			void navigateToWorkspace(first, navigate);
		} catch (error) {
			toast.error(
				`对战没能开始：${error instanceof Error ? error.message : String(error)}`,
			);
		} finally {
			setIsStarting(false);
		}
	};

	const onPromptKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.nativeEvent.isComposing) return;
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			void start();
		}
	};

	return (
		<div className="flex h-full min-h-0 flex-col overflow-y-auto">
			<div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-6 py-10">
				<header className="flex flex-col gap-1.5">
					<h1 className="flex items-center gap-2 text-xl font-semibold">
						<LuSwords className="size-5" />
						模型对战
					</h1>
					<p className="text-sm text-muted-foreground">
						同一个任务同时交给几个模型，各自在独立的会话里干活，互不干扰。开始后每个模型一个标签页，在标题栏切换着比；侧栏会把这一场归到一个分组里。
					</p>
				</header>

				<div className="flex flex-col gap-2">
					<Label htmlFor="arena-prompt">任务</Label>
					<Textarea
						id="arena-prompt"
						autoFocus
						value={prompt}
						onChange={(event) => setPrompt(event.target.value)}
						onKeyDown={onPromptKeyDown}
						placeholder="比如：给登录页加上记住我，写好测试"
						className="min-h-32 resize-y"
					/>
				</div>

				<div className="grid grid-cols-2 gap-3">
					<div className="flex min-w-0 flex-col gap-2">
						<Label>在哪台设备上跑</Label>
						<Select
							value={hostId ?? undefined}
							onValueChange={(value) => setHostChoice(value)}
						>
							<SelectTrigger aria-label="设备" className="w-full">
								<SelectValue placeholder="选择设备" />
							</SelectTrigger>
							<SelectContent>
								{localHostId && (
									<SelectItem value={localHostId}>
										{currentDeviceName ?? "本机"}（本机）
									</SelectItem>
								)}
								{otherHosts.map((host) => (
									<SelectItem key={host.id} value={host.id}>
										{host.name}
										{host.isOnline ? "" : "（离线）"}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
					<div className="flex min-w-0 flex-col gap-2">
						<Label>在哪个项目里</Label>
						<Select
							value={projectId ?? NO_PROJECT}
							onValueChange={(value) =>
								setProjectChoice(value === NO_PROJECT ? null : value)
							}
						>
							<SelectTrigger aria-label="项目" className="w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value={NO_PROJECT}>
									不关联项目（各开一个会话）
								</SelectItem>
								{hostProjects.map((project) => (
									<SelectItem key={project.id} value={project.id}>
										{project.name}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						{projectId && (
							<p className="text-xs text-muted-foreground">
								每个模型各开一个 worktree，改动不会互相覆盖。
							</p>
						)}
					</div>
				</div>

				<div className="flex flex-col gap-2">
					<div className="flex items-center justify-between">
						<Label>参赛模型（{contenders.length}）</Label>
						{!isFetched && hostOnline && (
							<span className="flex items-center gap-1 text-xs text-muted-foreground">
								<LuLoaderCircle className="size-3 animate-spin" />
								正在读取这台设备上的 agent…
							</span>
						)}
					</div>
					<ul className="flex flex-col gap-2">
						{contenders.map((contender, index) => (
							<li key={contender.key} className="flex items-center gap-2">
								<span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
									{index + 1}
								</span>
								<Select
									value={contender.agentId || undefined}
									onValueChange={(agentId) =>
										update(contender.key, { agentId, modelId: null })
									}
								>
									<SelectTrigger
										className="h-9 w-40 shrink-0"
										aria-label={`第 ${index + 1} 个的 agent`}
									>
										<SelectValue placeholder="选择 agent" />
									</SelectTrigger>
									<SelectContent>
										{agents.map((agent) => (
											<SelectItem key={agent.id} value={agent.id}>
												{agent.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<AgentModelSelect
									models={modelsOf(contender.agentId)}
									value={contender.modelId}
									onValueChange={(modelId) =>
										update(contender.key, { modelId })
									}
									defaultLabel="默认模型"
									disabled={!contender.agentId}
									triggerClassName="min-w-0 flex-1 justify-between"
								/>
								<Button
									type="button"
									variant="ghost"
									size="icon"
									className="size-8 shrink-0"
									aria-label={`移除第 ${index + 1} 个`}
									title={
										contenders.length <= MIN_CONTENDERS
											? `至少要 ${MIN_CONTENDERS} 个模型`
											: "移除"
									}
									disabled={contenders.length <= MIN_CONTENDERS}
									onClick={() =>
										setContenders((list) =>
											list.filter((c) => c.key !== contender.key),
										)
									}
								>
									<LuX className="size-4" />
								</Button>
							</li>
						))}
					</ul>
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="self-start"
						disabled={
							contenders.length >= MAX_CONTENDERS || agents.length === 0
						}
						title={
							contenders.length >= MAX_CONTENDERS
								? `最多 ${MAX_CONTENDERS} 个`
								: undefined
						}
						onClick={() => {
							const last = contenders.at(-1);
							setContenders((list) => [
								...list,
								withKey({
									agentId: last?.agentId ?? agents[0]?.id ?? "",
									modelId: null,
								}),
							]);
						}}
					>
						<LuPlus className="size-4" />
						添加模型
					</Button>
				</div>

				<div className="flex items-center justify-between gap-3 border-t pt-4">
					<p className="min-w-0 text-sm text-destructive">{blocker}</p>
					<Button
						type="button"
						disabled={!canStart}
						onClick={() => void start()}
						title="⌘/Ctrl + Enter"
					>
						{isStarting ? (
							<LuLoaderCircle className="size-4 animate-spin" />
						) : (
							<LuSwords className="size-4" />
						)}
						开始对战（{contenders.length} 个模型）
					</Button>
				</div>
			</div>
		</div>
	);
}
