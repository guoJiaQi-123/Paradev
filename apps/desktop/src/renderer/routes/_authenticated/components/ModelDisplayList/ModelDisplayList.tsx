import type { ModelDisplayAgent } from "@superset/shared/model-display";
import { Input } from "@superset/ui/input";
import { toast } from "@superset/ui/sonner";
import { Switch } from "@superset/ui/switch";
import { useQueries } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { LuSearch } from "react-icons/lu";
import { useHostUrlResolver } from "renderer/components/DiscussionRoom/DiscussionRoomsSync";
import {
	useModelDisplay,
	useSaveModelDisplay,
} from "renderer/hooks/useModelDisplay";
import { getHostServiceClientByUrl } from "renderer/lib/host-service-client";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { useLocalHostService } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider";

/**
 * Which of this agent's models the pickers show, and under what name. The
 * list is every model any reachable host offers for the agent (this Mac and
 * the devbox can differ); the choice is saved on the devbox, so the phone
 * picks it up too.
 */
export function ModelDisplayList({ presetId }: { presetId: string }) {
	const { activeHostUrl } = useLocalHostService();
	const { workspaces } = useHostWorkspaces();
	const resolveHost = useHostUrlResolver();
	const hostUrls = useMemo(
		() => [
			...new Set([
				...(activeHostUrl ? [activeHostUrl] : []),
				...workspaces.flatMap((w) => {
					const url = resolveHost(w);
					return url ? [url] : [];
				}),
			]),
		],
		[activeHostUrl, workspaces, resolveHost],
	);
	const catalogs = useQueries({
		queries: hostUrls.map((url) => ({
			queryKey: ["model-display-catalog", url, presetId],
			queryFn: () =>
				getHostServiceClientByUrl(url).agents.models.query({
					agent: presetId,
					surface: "chat" as const,
				}),
			staleTime: 5 * 60_000,
			retry: false,
		})),
	});
	const loading = catalogs.some((query) => query.isPending);
	const models = useMemo(() => {
		const seen = new Map<string, string>();
		for (const query of catalogs) {
			for (const model of query.data?.models ?? []) {
				if (!seen.has(model.id)) seen.set(model.id, model.label);
			}
		}
		return [...seen].map(([id, label]) => ({ id, label }));
	}, [catalogs]);

	const prefs = useModelDisplay();
	const save = useSaveModelDisplay();
	const agent = prefs.agents[presetId] ?? {};
	const hidden = new Set(agent.hidden ?? []);
	const update = (next: ModelDisplayAgent) =>
		save.mutate(
			{ agents: { ...prefs.agents, [presetId]: next } },
			{ onError: (error) => toast.error(`没有保存：${error.message}`) },
		);
	const setShown = (id: string, shown: boolean) =>
		update({
			...agent,
			hidden: shown
				? (agent.hidden ?? []).filter((other) => other !== id)
				: [...(agent.hidden ?? []), id],
		});
	const setAlias = (id: string, text: string) => {
		const alias = text.trim();
		if ((agent.aliases?.[id] ?? "") === alias) return;
		const { [id]: _old, ...rest } = agent.aliases ?? {};
		update({ ...agent, aliases: alias ? { ...rest, [id]: alias } : rest });
	};

	const [query, setQuery] = useState("");
	const needle = query.trim().toLowerCase();
	const matches = models.filter((model) =>
		[model.id, model.label, agent.aliases?.[model.id] ?? ""].some((text) =>
			text.toLowerCase().includes(needle),
		),
	);
	const shownCount = models.filter((model) => !hidden.has(model.id)).length;

	if (models.length === 0) {
		return (
			<p className="text-sm text-muted-foreground">
				{loading ? "正在读取模型列表…" : "没有读到模型列表，主机可能离线。"}
			</p>
		);
	}
	return (
		<div className="flex min-h-0 flex-col gap-2">
			<div className="flex items-center gap-3">
				<div className="relative flex-1">
					<LuSearch className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
					<Input
						aria-label="搜索模型"
						className="h-8 pl-8"
						placeholder="搜索模型"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
					/>
				</div>
				<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
					显示 {shownCount} / {models.length}
				</span>
			</div>
			{matches.length === 0 ? (
				<p className="py-6 text-center text-sm text-muted-foreground">
					没有匹配的模型
				</p>
			) : (
				<div className="min-h-0 divide-y divide-border overflow-y-auto rounded-md border border-border">
					{matches.map((model) => (
						<div key={model.id} className="flex items-center gap-3 px-3 py-2">
							<Switch
								checked={!hidden.has(model.id)}
								onCheckedChange={(shown) => setShown(model.id, shown)}
								aria-label={`显示 ${model.label}`}
							/>
							<div className="min-w-0 flex-1">
								<div className="truncate text-sm">{model.label}</div>
								<div className="truncate font-mono text-[11px] text-muted-foreground">
									{model.id}
								</div>
							</div>
							<Input
								key={`${model.id}:${agent.aliases?.[model.id] ?? ""}`}
								aria-label={`${model.label} 的别名`}
								className="h-8 w-44"
								placeholder="别名"
								defaultValue={agent.aliases?.[model.id] ?? ""}
								onBlur={(event) => setAlias(model.id, event.target.value)}
								onKeyDown={(event) => {
									if (event.key === "Enter") event.currentTarget.blur();
								}}
							/>
						</div>
					))}
				</div>
			)}
		</div>
	);
}
