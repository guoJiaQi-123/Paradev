import { prompt } from "@superset/alert-prompt";
import type { ModelDisplayAgent } from "@superset/shared/model-display";
import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";
import { Alert, Pressable, ScrollView, Switch, View } from "react-native";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { useModelDisplay, useSaveModelDisplay } from "@/hooks/useModelDisplay";
import { getHostServiceClientByUrl } from "@/lib/host-service/client";
import { useRoomHosts } from "@/screens/(authenticated)/discussions/hooks/useDiscussionRooms";

/** The agents a chat can run (chat/core's ACP harnesses), in picker order. */
const AGENTS = [
	{ presetId: "claude", label: "Claude" },
	{ presetId: "codex", label: "Codex" },
	{ presetId: "pi", label: "Pi" },
	{ presetId: "pdev", label: "Pdev" },
	{ presetId: "opencode", label: "OpenCode" },
];

/**
 * Settings → 模型显示, the same list as desktop's: per agent, which models the
 * pickers show and under what name. Saved on the devbox, so a change here or
 * on the desktop shows up on both.
 */
export function ModelDisplayScreen() {
	const { hosts, loading: hostsLoading } = useRoomHosts();
	const pairs = useMemo(
		() =>
			hosts.flatMap((host) =>
				AGENTS.map((agent) => ({ url: host.url, presetId: agent.presetId })),
			),
		[hosts],
	);
	const catalogs = useQueries({
		queries: pairs.map(({ url, presetId }) => ({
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
	const loading = hostsLoading || catalogs.some((query) => query.isPending);
	const modelsByAgent = useMemo(() => {
		const byAgent = new Map<string, Map<string, string>>();
		pairs.forEach(({ presetId }, index) => {
			const seen = byAgent.get(presetId) ?? new Map<string, string>();
			for (const model of catalogs[index]?.data?.models ?? []) {
				if (!seen.has(model.id)) seen.set(model.id, model.label);
			}
			byAgent.set(presetId, seen);
		});
		return byAgent;
	}, [pairs, catalogs]);

	const prefs = useModelDisplay();
	const save = useSaveModelDisplay();
	const update = (presetId: string, next: ModelDisplayAgent) =>
		save.mutate(
			{ agents: { ...prefs.agents, [presetId]: next } },
			{
				onError: (error) =>
					Alert.alert(
						"没有保存",
						error instanceof Error ? error.message : String(error),
					),
			},
		);
	const setShown = (presetId: string, id: string, shown: boolean) => {
		const agent = prefs.agents[presetId] ?? {};
		update(presetId, {
			...agent,
			hidden: shown
				? (agent.hidden ?? []).filter((other) => other !== id)
				: [...(agent.hidden ?? []), id],
		});
	};
	const editAlias = async (presetId: string, id: string, label: string) => {
		const agent = prefs.agents[presetId] ?? {};
		const text = await prompt({
			title: "模型别名",
			message: `${label}（${id}）。留空就用原名。`,
			defaultValue: agent.aliases?.[id] ?? "",
			confirmText: "保存",
		});
		if (text == null) return;
		const alias = text.trim();
		const { [id]: _old, ...rest } = agent.aliases ?? {};
		update(presetId, {
			...agent,
			aliases: alias ? { ...rest, [id]: alias } : rest,
		});
	};

	const sections = AGENTS.filter(
		(agent) => (modelsByAgent.get(agent.presetId)?.size ?? 0) > 0,
	);

	return (
		<ScrollView
			className="bg-background flex-1"
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: 48 }}
		>
			<Text className="text-muted-foreground text-[13px]">
				关掉的模型不会出现在模型选择里（正在用的除外）。点模型名可以起别名。电脑和手机共用这份设置。
			</Text>
			{sections.length === 0 ? (
				<View className="items-center py-10">
					{loading ? (
						<Spinner className="size-5" />
					) : (
						<Text className="text-muted-foreground text-center">
							没有读到模型列表，主机可能都离线了。
						</Text>
					)}
				</View>
			) : (
				sections.map((agent) => {
					const agentPrefs = prefs.agents[agent.presetId] ?? {};
					const hidden = new Set(agentPrefs.hidden ?? []);
					return (
						<View key={agent.presetId} className="gap-1">
							<Text className="text-muted-foreground px-1 text-xs font-medium">
								{agent.label}
							</Text>
							<View className="bg-card border-border rounded-xl border">
								{[...(modelsByAgent.get(agent.presetId) ?? [])].map(
									([id, label], index) => {
										const alias = agentPrefs.aliases?.[id];
										return (
											<View
												key={id}
												className={`flex-row items-center gap-3 px-3 py-2.5 ${index > 0 ? "border-border border-t" : ""}`}
											>
												<Pressable
													className="flex-1"
													onPress={() =>
														void editAlias(agent.presetId, id, label)
													}
												>
													<Text numberOfLines={1}>{alias ?? label}</Text>
													<Text
														className="text-muted-foreground text-[11px]"
														numberOfLines={1}
													>
														{alias ? `${label} · ${id}` : id}
													</Text>
												</Pressable>
												<Switch
													value={!hidden.has(id)}
													onValueChange={(shown) =>
														setShown(agent.presetId, id, shown)
													}
												/>
											</View>
										);
									},
								)}
							</View>
						</View>
					);
				})
			)}
		</ScrollView>
	);
}
