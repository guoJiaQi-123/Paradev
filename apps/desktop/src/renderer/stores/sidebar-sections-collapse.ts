import { create } from "zustand";
import { devtools, persist } from "zustand/middleware";

export type SidebarSectionKey =
	| "archived"
	| "channels"
	| "cloud"
	| "devs"
	| "pinned"
	| "sessions"
	| "workspaces";

const SIDEBAR_SECTIONS_COLLAPSE_STORAGE_KEY = "sidebar-workspaces-collapse";

interface SidebarSectionsCollapseState {
	collapsed: Record<SidebarSectionKey, boolean>;
	toggle: (section: SidebarSectionKey) => void;
}

export const useSidebarSectionsCollapseStore =
	create<SidebarSectionsCollapseState>()(
		devtools(
			persist(
				(set) => ({
					collapsed: {
						archived: true,
						channels: false,
						cloud: false,
						devs: false,
						pinned: false,
						sessions: false,
						workspaces: false,
					},
					toggle: (section) =>
						set((state) => ({
							collapsed: {
								...state.collapsed,
								[section]: !state.collapsed[section],
							},
						})),
				}),
				{
					// Legacy key: v0 held only the workspaces-list flag as
					// { isCollapsed }, before Pinned/Sessions became collapsible.
					name: SIDEBAR_SECTIONS_COLLAPSE_STORAGE_KEY,
					version: 1,
					migrate: (persisted, version) => {
						if (version === 0) {
							const state = persisted as { isCollapsed?: boolean };
							return {
								collapsed: {
									archived: true,
									channels: false,
									cloud: false,
									devs: false,
									pinned: false,
									sessions: false,
									workspaces: state.isCollapsed ?? false,
								},
							};
						}
						const state = persisted as Partial<SidebarSectionsCollapseState>;
						return {
							...state,
							collapsed: {
								archived: true,
								channels: false,
								cloud: false,
								devs: false,
								pinned: false,
								sessions: false,
								workspaces: false,
								...state.collapsed,
							},
						} as SidebarSectionsCollapseState;
					},
				},
			),
		),
	);
