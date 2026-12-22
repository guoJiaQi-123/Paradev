import { Label } from "@superset/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@superset/ui/select";
import { toast } from "@superset/ui/sonner";
import { cn } from "@superset/ui/utils";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { LuLaptop, LuServer } from "react-icons/lu";
import { useHostUrl } from "renderer/hooks/host-service/useHostTargetUrl";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { getHostServiceClientByUrl } from "renderer/lib/host-service-client";
import { showHostServiceUnavailableToast } from "renderer/lib/host-service-unavailable";
import { useWorkspaceHostOptions } from "renderer/routes/_authenticated/components/DashboardNewWorkspaceModal/components/DashboardNewWorkspaceForm/components/DevicePicker/hooks/useWorkspaceHostOptions";
import { useLocalHostService } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider";
import { useWorkspaceCreateDefaultsStore } from "renderer/stores/workspace-create-defaults";

const LOCAL_HOST_SENTINEL = "__local__";

export interface ProjectTargetHostOption {
	id: string;
	/** Actual host machineId to pass to routing/URLs (undefined if unknown local). */
	machineId: string | undefined;
	name: string;
	isLocal: boolean;
	isOnline: boolean;
}

export function useProjectTargetHost(open: boolean) {
	const hostService = useLocalHostService();
	const { currentDeviceName, localHostId, otherHosts } =
		useWorkspaceHostOptions();
	const { data: localHomeDir } = electronTrpc.window.getHomeDir.useQuery();

	const localOptionId = localHostId ?? LOCAL_HOST_SENTINEL;

	const hosts = useMemo<ProjectTargetHostOption[]>(() => {
		const remote: ProjectTargetHostOption[] = otherHosts.map((h) => ({
			id: h.id,
			machineId: h.id,
			name: h.name,
			isLocal: false,
			isOnline: h.isOnline,
		}));
		const local: ProjectTargetHostOption = {
			id: localOptionId,
			machineId: localHostId ?? undefined,
			name: currentDeviceName ?? "This device",
			isLocal: true,
			isOnline: true,
		};
		return [...remote, local];
	}, [otherHosts, localOptionId, localHostId, currentDeviceName]);

	const [selectedHostId, setSelectedHostId] = useState<string>(localOptionId);
	const [hostTouched, setHostTouched] = useState(false);
	const [parentDir, setParentDir] = useState("");
	const [pathTouched, setPathTouched] = useState(false);

	// Reset selection to match the active/remembered workspace host when opened.
	useEffect(() => {
		if (!open) {
			setHostTouched(false);
			setPathTouched(false);
			return;
		}
		if (hostTouched) return;
		const lastHostId = useWorkspaceCreateDefaultsStore.getState().lastHostId;
		const matched = lastHostId
			? hosts.find((h) => h.id === lastHostId && h.isOnline)
			: null;
		setSelectedHostId(matched ? matched.id : localOptionId);
	}, [open, hosts, localOptionId, hostTouched]);

	const selectedHost = useMemo(
		() => hosts.find((h) => h.id === selectedHostId) ?? hosts[hosts.length - 1],
		[hosts, selectedHostId],
	);

	const targetHostUrl = useHostUrl(
		selectedHost?.isLocal ? null : selectedHost?.id,
	);

	const remoteHomeQuery = useQuery({
		queryKey: ["host-home-dir", targetHostUrl],
		enabled: open && !!selectedHost && !selectedHost.isLocal && !!targetHostUrl,
		staleTime: 5 * 60_000,
		queryFn: async () => {
			if (!targetHostUrl) return null;
			const result = await getHostServiceClientByUrl(
				targetHostUrl,
			).filesystem.browseHost.query({});
			return result.homePath;
		},
	});

	const hostHomeDir = selectedHost?.isLocal
		? (localHomeDir ?? null)
		: (remoteHomeQuery.data ?? null);

	const defaultParentDir = hostHomeDir
		? `${hostHomeDir}/.paradev/projects`
		: "";

	useEffect(() => {
		if (!open || pathTouched) return;
		if (defaultParentDir) {
			setParentDir(defaultParentDir);
		}
	}, [open, pathTouched, defaultParentDir]);

	const selectHost = useCallback((nextHostId: string) => {
		setSelectedHostId(nextHostId);
		setHostTouched(true);
		setPathTouched(false);
		setParentDir("");
	}, []);

	const updateParentDir = useCallback((nextPath: string) => {
		setParentDir(nextPath);
		setPathTouched(true);
	}, []);

	const resetLocation = useCallback(() => {
		setHostTouched(false);
		setPathTouched(false);
	}, []);

	const resolveSubmitHostUrl = useCallback(
		async (
			action: "createProject" | "cloneRepository",
		): Promise<string | null> => {
			if (!selectedHost || selectedHost.isLocal) {
				const url = await hostService.waitForHostReady();
				if (!url) {
					showHostServiceUnavailableToast(hostService, { action });
					return null;
				}
				return url;
			}
			if (!selectedHost.isOnline || !targetHostUrl) {
				toast.error(`Host "${selectedHost.name}" is currently offline.`);
				return null;
			}
			return targetHostUrl;
		},
		[selectedHost, hostService, targetHostUrl],
	);

	// Avoid passing a not-yet-created default `.paradev/projects` path to
	// RemotePathPicker (browseHost throws NOT_FOUND for non-existent folders).
	const remotePickerInitialPath =
		parentDir && parentDir !== defaultParentDir
			? parentDir
			: (remoteHomeQuery.data ?? null);

	return {
		hosts,
		selectedHost,
		targetHostUrl,
		parentDir,
		setParentDir: updateParentDir,
		selectHost,
		resetLocation,
		resolveSubmitHostUrl,
		isLoadingHomeDir: !selectedHost?.isLocal && remoteHomeQuery.isLoading,
		remotePickerInitialPath,
	};
}

interface ProjectHostSelectProps {
	hosts: ProjectTargetHostOption[];
	selectedHost: ProjectTargetHostOption | undefined;
	onSelectHost: (hostId: string) => void;
	disabled?: boolean;
	id?: string;
}

export function ProjectHostSelect({
	hosts,
	selectedHost,
	onSelectHost,
	disabled,
	id = "project-host",
}: ProjectHostSelectProps) {
	if (hosts.length <= 1 || !selectedHost) return null;

	return (
		<div className="flex flex-col gap-1.5">
			<Label htmlFor={id} className="text-xs">
				Host
			</Label>
			<Select
				value={selectedHost.id}
				onValueChange={onSelectHost}
				disabled={disabled}
			>
				<SelectTrigger id={id} className="h-9 text-xs">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{hosts.map((host) => {
						const Icon = host.isLocal ? LuLaptop : LuServer;
						return (
							<SelectItem
								key={host.id}
								value={host.id}
								disabled={!host.isOnline}
								className="text-xs"
							>
								<span className="flex items-center gap-2">
									<Icon className="size-3.5 shrink-0 text-muted-foreground" />
									<span className="truncate">{host.name}</span>
									{host.isLocal && (
										<span className="text-[11px] text-muted-foreground">
											(This device)
										</span>
									)}
									<span
										className={cn(
											"size-1.5 shrink-0 rounded-full",
											host.isOnline
												? "bg-emerald-500"
												: "bg-muted-foreground/40",
										)}
									/>
								</span>
							</SelectItem>
						);
					})}
				</SelectContent>
			</Select>
		</div>
	);
}
