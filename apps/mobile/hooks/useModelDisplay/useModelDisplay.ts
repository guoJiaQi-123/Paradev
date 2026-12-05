import {
	EMPTY_MODEL_DISPLAY,
	type ModelDisplayPrefs,
} from "@superset/shared/model-display";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { env } from "@/lib/env";

const QUERY_KEY = ["model-display"];
const url = () =>
	`${env.EXPO_PUBLIC_API_URL.replace(/\/$/, "")}/api/model-display`;

/** Which models the pickers show and what they call them — set on desktop, saved on the devbox. */
export function useModelDisplay(): ModelDisplayPrefs {
	return (
		useQuery({
			queryKey: QUERY_KEY,
			queryFn: async (): Promise<ModelDisplayPrefs> => {
				const res = await fetch(url());
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				return res.json();
			},
			staleTime: 60_000,
		}).data ?? EMPTY_MODEL_DISPLAY
	);
}

export function useSaveModelDisplay() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (
			prefs: ModelDisplayPrefs,
		): Promise<ModelDisplayPrefs> => {
			const res = await fetch(url(), {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(prefs),
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return res.json();
		},
		onMutate: (prefs) => {
			const before = queryClient.getQueryData<ModelDisplayPrefs>(QUERY_KEY);
			queryClient.setQueryData(QUERY_KEY, prefs);
			return { before };
		},
		onError: (_error, _prefs, context) =>
			queryClient.setQueryData(QUERY_KEY, context?.before),
		onSuccess: (saved) => queryClient.setQueryData(QUERY_KEY, saved),
	});
}
