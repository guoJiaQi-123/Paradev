import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/apiFetch";

type Archive = { archivedAt: Record<string, number> };

const QUERY_KEY = ["workspace-archive"];
const EMPTY: Record<string, number> = {};
const PATH = "/api/workspace-archive";

/**
 * Archived workspaces by id → when, shared with desktop's sidebar 已归档
 * through the devbox: archive on either and it is archived on both. Nothing
 * on the host is touched.
 */
export function useArchivedAt(): Record<string, number> {
	return (
		useQuery({
			queryKey: QUERY_KEY,
			queryFn: async (): Promise<Archive> => {
				const res = await apiFetch(PATH);
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				return res.json();
			},
			staleTime: 15_000,
			refetchInterval: 60_000,
		}).data?.archivedAt ?? EMPTY
	);
}

/** Archive or bring back one or many, shown at once and undone if the save fails. */
export function useSetArchived() {
	const queryClient = useQueryClient();
	const mutation = useMutation({
		mutationFn: async ({
			ids,
			archived,
		}: {
			ids: string[];
			archived: boolean;
		}): Promise<Archive> => {
			const res = await apiFetch(PATH, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ ids, archived }),
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return res.json();
		},
		onMutate: ({ ids, archived }) => {
			const before = queryClient.getQueryData<Archive>(QUERY_KEY);
			const archivedAt = { ...(before?.archivedAt ?? {}) };
			const now = Date.now();
			for (const id of ids) {
				if (archived) archivedAt[id] ??= now;
				else delete archivedAt[id];
			}
			queryClient.setQueryData<Archive>(QUERY_KEY, { archivedAt });
			return { before };
		},
		onError: (_error, _input, context) =>
			queryClient.setQueryData(QUERY_KEY, context?.before),
		onSuccess: (saved) => queryClient.setQueryData(QUERY_KEY, saved),
	});
	return (ids: string[], archived: boolean) =>
		mutation.mutate({ ids, archived });
}
