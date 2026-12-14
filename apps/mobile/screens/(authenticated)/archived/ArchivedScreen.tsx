import { useMemo } from "react";
import { ScrollView } from "react-native";
import { Text } from "@/components/ui/text";
import { useHostsWorkspaces } from "@/hooks/useHostWorkspaces";
import { useArchivedAt } from "@/hooks/useWorkspaceArchive";
import { WorkspaceRow } from "@/screens/(authenticated)/(home)/home/components/WorkspaceRow";
import { useScopeSelection } from "@/screens/(authenticated)/(home)/hooks/useScopeSelection";

/** What home's places archived on this phone, last archived first. */
export function ArchivedScreen() {
	const { hosts } = useScopeSelection();
	const { workspaces, cache } = useHostsWorkspaces(hosts);
	const archivedAt = useArchivedAt();
	const archived = useMemo(
		() =>
			workspaces
				.filter((w) => w.id in archivedAt)
				.sort((a, b) => (archivedAt[b.id] ?? 0) - (archivedAt[a.id] ?? 0)),
		[workspaces, archivedAt],
	);

	return (
		<ScrollView
			className="bg-background flex-1"
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={{ paddingTop: 8, paddingBottom: 48 }}
		>
			<Text className="text-muted-foreground px-5 pb-3 text-[13px]">
				右滑一项再点「取消归档」即可恢复，长按看更多操作。归档和电脑端同步，主机上的工作区和会话都不受影响。
			</Text>
			{archived.length === 0 ? (
				<Text className="text-muted-foreground py-16 text-center text-[14px]">
					没有已归档的工作区
				</Text>
			) : (
				archived.map((workspace) => (
					<WorkspaceRow
						key={workspace.id}
						workspace={workspace}
						diffStats={null}
						cache={cache}
						sessions={[]}
						onCopied={() => {}}
						disabled={
							!hosts.find((host) => host.machineId === workspace.hostId)
								?.isOnline
						}
						separator
					/>
				))
			)}
		</ScrollView>
	);
}
