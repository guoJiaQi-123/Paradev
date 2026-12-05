import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/**
 * Device-local archive, like desktop's sidebar 归档 (which lives in the
 * desktop's own storage, so the phone keeps its own): archived workspaces
 * leave home and wait under 已归档, nothing on the host is touched.
 */
interface ArchivedWorkspacesStore {
	archivedAt: Record<string, number>;
	toggleArchive: (workspaceId: string) => void;
}

export const useArchivedWorkspacesStore = create<ArchivedWorkspacesStore>()(
	persist(
		(set) => ({
			archivedAt: {},
			toggleArchive: (workspaceId) => {
				set((state) => {
					if (workspaceId in state.archivedAt) {
						const { [workspaceId]: _removed, ...archivedAt } = state.archivedAt;
						return { archivedAt };
					}
					return {
						archivedAt: { ...state.archivedAt, [workspaceId]: Date.now() },
					};
				});
			},
		}),
		{
			name: "archived-workspaces-v1",
			storage: createJSONStorage(() => AsyncStorage),
		},
	),
);
