import { Dialog, DialogContent, DialogDescription } from "@superset/ui/dialog";
import { toast } from "@superset/ui/sonner";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useLaunchGoalWorkspace } from "renderer/components/DailyPlan/hooks/useLaunchGoalWorkspace";
import { useTodayPlan } from "renderer/components/DailyPlan/hooks/useTodayPlan";
import {
	getIsoWeekKey,
	type PlanItem,
	type PlanSessionLine,
	type PlanWorkspaceLink,
} from "renderer/components/DailyPlan/types";
import { navigateToWorkspace } from "renderer/routes/_authenticated/_dashboard/utils/workspace-navigation";
import { PlanDialogHeader } from "./components/PlanDialogHeader";
import { ReviewPanel } from "./components/ReviewPanel";
import { TodayGoals } from "./components/TodayGoals";
import type { GoalScope } from "./components/TodayGoals/components/UnplannedWork/components/AssignGoalMenu";
import { usePlanDay } from "./hooks/usePlanDay";

/** Today's plan and review in one centered dialog: goals on the left, the review on the right. */
export function PlanDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const navigate = useNavigate();
	const { date, plan, isError, refetch, act } = useTodayPlan({
		live: open,
		day: usePlanDay(open),
	});
	const launchGoalWorkspace = useLaunchGoalWorkspace();
	const [busy, setBusy] = useState(false);
	const [learned, setLearned] = useState("");
	const [next, setNext] = useState("");

	useEffect(() => {
		if (open) void refetch();
	}, [open, refetch]);

	const run = async (body: Record<string, unknown>, success?: string) => {
		setBusy(true);
		try {
			await act(body);
			if (success) toast.success(success);
			return true;
		} catch (error) {
			toast.error(
				`没有保存：${error instanceof Error ? error.message : String(error)}`,
			);
			return false;
		} finally {
			setBusy(false);
		}
	};

	const saveReview = async () => {
		if (!plan) return;
		const saved = await run(
			{
				action: "write-review",
				done: plan.reviewDraft,
				learned: learned.trim(),
				next: next.trim(),
			},
			"复盘已保存，也写进了成长日志",
		);
		if (saved) {
			setLearned("");
			setNext("");
		}
	};

	const linkBody = (scope: GoalScope, item: PlanItem) => ({
		view: scope,
		key: scope === "week" ? getIsoWeekKey(date) : date,
		itemId: item.id,
	});

	const link = (
		scope: GoalScope,
		item: PlanItem,
		workspace: PlanWorkspaceLink,
	) =>
		run(
			{ action: "link-workspace", ...linkBody(scope, item), workspace },
			`「${workspace.name}」归到了「${item.title}」`,
		);

	const unlink = async (item: PlanItem, workspace: PlanWorkspaceLink) => {
		const done = await run({
			action: "unlink-workspace",
			...linkBody("day", item),
			workspace,
		});
		if (!done) return;
		toast.success(`已解除「${workspace.name}」`, {
			action: {
				label: "撤销",
				onClick: () => void link("day", item, workspace),
			},
		});
	};

	const openWorkspace = (workspaceId: string, session?: PlanSessionLine) => {
		onOpenChange(false);
		const target = session?.chatSessionId
			? { sessionId: session.chatSessionId }
			: { terminalId: session?.terminalId };
		void navigateToWorkspace(workspaceId, navigate, {
			search: session
				? { ...target, focusRequestId: crypto.randomUUID() }
				: undefined,
		});
	};

	const openPlan = () => {
		onOpenChange(false);
		void navigate({ to: "/plan" });
	};

	return (
		<Dialog modal open={open} onOpenChange={onOpenChange}>
			<DialogContent
				showCloseButton={false}
				onOpenAutoFocus={(event) => event.preventDefault()}
				className="flex h-[min(920px,90vh)] flex-col gap-0 overflow-hidden rounded-xl p-0 shadow-2xl sm:max-w-[min(1200px,calc(100%-4rem))]"
			>
				<DialogDescription className="sr-only">
					今天要推进的目标和今天的复盘
				</DialogDescription>
				<PlanDialogHeader date={date} plan={plan} onOpenPlan={openPlan} />
				{plan ? (
					<div className="min-h-0 flex-1 overflow-y-auto md:grid md:grid-cols-[minmax(0,1fr)_minmax(320px,38%)] md:grid-rows-[minmax(0,1fr)] md:overflow-hidden">
						<TodayGoals
							plan={plan}
							busy={busy}
							run={run}
							onOpenPlan={openPlan}
							onOpenWorkspace={openWorkspace}
							onLink={(scope, item, workspace) =>
								void link(scope, item, workspace)
							}
							onUnlink={(item, workspace) => void unlink(item, workspace)}
							onCreateWorkspace={(item) => {
								onOpenChange(false);
								launchGoalWorkspace(item, { view: "day", key: date });
							}}
						/>
						<ReviewPanel
							plan={plan}
							busy={busy}
							learned={learned}
							next={next}
							onLearnedChange={setLearned}
							onNextChange={setNext}
							onSave={() => void saveReview()}
						/>
					</div>
				) : (
					<div className="flex flex-1 items-center justify-center px-6 text-sm text-muted-foreground">
						{isError
							? "读不到计划。确认 Devbox 上的服务在跑，再打开一次"
							: "正在读取今天的计划…"}
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}
