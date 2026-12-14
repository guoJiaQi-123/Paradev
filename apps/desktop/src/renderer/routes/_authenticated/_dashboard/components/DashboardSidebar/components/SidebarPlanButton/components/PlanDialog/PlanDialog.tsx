import { Dialog, DialogContent, DialogDescription } from "@superset/ui/dialog";
import { toast } from "@superset/ui/sonner";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTodayPlan } from "renderer/components/DailyPlan/hooks/useTodayPlan";
import { PlanDialogHeader } from "./components/PlanDialogHeader";
import { ReviewPanel } from "./components/ReviewPanel";
import { TodayGoals } from "./components/TodayGoals";

/** Today's plan and review in one centered dialog: goals on the left, the review on the right. */
export function PlanDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const navigate = useNavigate();
	const { date, plan, isError, act } = useTodayPlan();
	const [busy, setBusy] = useState(false);
	const [learned, setLearned] = useState("");
	const [next, setNext] = useState("");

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

	const openPlan = () => {
		onOpenChange(false);
		void navigate({ to: "/plan" });
	};

	return (
		<Dialog modal open={open} onOpenChange={onOpenChange}>
			<DialogContent
				showCloseButton={false}
				onOpenAutoFocus={(event) => event.preventDefault()}
				className="flex h-[min(640px,85vh)] flex-col gap-0 overflow-hidden rounded-xl p-0 shadow-2xl sm:max-w-[820px]"
			>
				<DialogDescription className="sr-only">
					今天要推进的目标和今天的复盘
				</DialogDescription>
				<PlanDialogHeader date={date} plan={plan} onOpenPlan={openPlan} />
				{plan ? (
					<div className="min-h-0 flex-1 overflow-y-auto md:grid md:grid-cols-[minmax(0,1fr)_320px] md:grid-rows-[minmax(0,1fr)] md:overflow-hidden">
						<TodayGoals
							plan={plan}
							busy={busy}
							run={run}
							onOpenPlan={openPlan}
							onOpenWorkspace={(workspaceId) => {
								onOpenChange(false);
								void navigate({
									to: "/workspace/$workspaceId",
									params: { workspaceId },
								});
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
