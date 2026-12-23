import { createContext, useContext } from "react";

const SidebarHostGroupContext = createContext<string | null>(null);

export const SidebarHostGroupProvider = SidebarHostGroupContext.Provider;

/** The host named by the header above this row, or null when no header is. */
export function useSidebarHostGroupId(): string | null {
	return useContext(SidebarHostGroupContext);
}
