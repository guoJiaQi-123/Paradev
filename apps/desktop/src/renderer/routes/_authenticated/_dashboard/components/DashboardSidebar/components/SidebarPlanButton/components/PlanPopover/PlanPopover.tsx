import { toast } from "@superset/ui/sonner";
import { useState } from "react";
import { LuArrowUpRight } from "react-icons/lu";
import { useTodayPlan } from "renderer/components/DailyPlan/hooks/useTodayPlan";
import { formatDayLabel } from "renderer/components/DailyPlan/types";
import { PlanSummary } from "./components/PlanSummary";

/** Today at a glance: the goals to push, the week's goals to pick from, and the review. */
export function PlanPopover({ onOpenPlan }: { onOpenPlan: () => void }) {
	const { date, plan, isError, act } = useTodayPlan();
	const [learned, setLearned] = useState("");
	const [next, setNext] = useState("");
	const [busy, setBusy] = useState(false);
	const run = async (body: Record<string, unknown>, success?: string) => {
		setBusy(true);
		try {
			await act(body);
			if (success) toast.success(success);
		} catch (error) {
			toast.error(
				`没有保存：${error instanceof Error ? error.message : String(error)}`,
			);
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className="flex max-h-[min(640px,80vh)] flex-col">
			<div className="flex shrink-0 items-center justify-between border-b px-3 py-2">
				<span className="text-[13px] font-medium">
					今天 · {formatDayLabel(date)}
				</span>
				<button
					type="button"
					onClick={onOpenPlan}
					className="inline-flex items-center gap-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
				>
					完整计划
					<LuArrowUpRight className="size-3" />
				</button>
			</div>
			<div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
				{plan ? (
					<PlanSummary
						plan={plan}
						busy={busy}
						run={run}
						learned={learned}
						next={next}
						setLearned={setLearned}
						setNext={setNext}
					/>
				) : (
					<div className="text-xs text-muted-foreground">
						{isError ? "读不到计划，确认 Devbox 上的服务在跑" : "正在读取…"}
					</div>
				)}
			</div>
		</div>
	);
}
