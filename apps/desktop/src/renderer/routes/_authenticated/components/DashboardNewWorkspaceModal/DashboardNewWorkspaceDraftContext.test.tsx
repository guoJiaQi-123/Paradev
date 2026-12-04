import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { useNewWorkspaceDraftStore } from "renderer/stores/new-workspace-draft";
import {
	DashboardNewWorkspaceDraftProvider,
	useDashboardNewWorkspaceDraft,
} from "./DashboardNewWorkspaceDraftContext";

afterEach(() => {
	cleanup();
	useNewWorkspaceDraftStore.getState().resetDraft();
});

const wrapper = ({ children }: PropsWithChildren) => (
	<DashboardNewWorkspaceDraftProvider onClose={() => {}}>
		{children}
	</DashboardNewWorkspaceDraftProvider>
);

describe("useDashboardNewWorkspaceDraft", () => {
	// The plan page's "去执行" stores the goal here; submit reads it from this
	// draft to auto-bind the created workspace back to that goal.
	test("exposes the plan goal set before opening the new-workspace screen", () => {
		const target = {
			view: "day" as const,
			key: "2026-12-03",
			itemId: "goal-1",
			itemTitle: "难度标签",
		};
		useNewWorkspaceDraftStore
			.getState()
			.updateDraft({ planLinkTarget: target });

		const { result } = renderHook(() => useDashboardNewWorkspaceDraft(), {
			wrapper,
		});
		expect(result.current.draft.planLinkTarget).toEqual(target);

		act(() => result.current.closeAndResetDraft());
		expect(useNewWorkspaceDraftStore.getState().planLinkTarget).toBeNull();
	});
});
