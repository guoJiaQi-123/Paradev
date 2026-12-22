import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import {
	type PlanLinkTarget,
	useNewWorkspaceDraftStore,
} from "renderer/stores/new-workspace-draft";
import type { PlanItem } from "../../types";

/** Opens the new-workspace page filled in from a goal; the workspace links to the goal once created. */
export function useLaunchGoalWorkspace() {
	const navigate = useNavigate();
	return useCallback(
		(item: PlanItem, target: Pick<PlanLinkTarget, "view" | "key">) => {
			const pendingSubs = (item.subtasks ?? []).filter((s) => !s.done);
			const prompt = [
				`[${item.priority}] ${item.title}`,
				item.notes?.trim() ? `背景与要求：${item.notes.trim()}` : "",
				pendingSubs.length > 0
					? `子目标清单：\n${pendingSubs.map((s) => `- ${s.title}`).join("\n")}`
					: "",
			]
				.filter(Boolean)
				.join("\n\n");
			useNewWorkspaceDraftStore.getState().updateDraft({
				promptDraft: [{ type: "text", text: prompt }],
				workspaceName: item.title.slice(0, 40),
				planLinkTarget: {
					view: target.view,
					key: target.key,
					itemId: item.id,
					itemTitle: item.title,
				},
			});
			void navigate({ to: "/new-workspace" });
		},
		[navigate],
	);
}
