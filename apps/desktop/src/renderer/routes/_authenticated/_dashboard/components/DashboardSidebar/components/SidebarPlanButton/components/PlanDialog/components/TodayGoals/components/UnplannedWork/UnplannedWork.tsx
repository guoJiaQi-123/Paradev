import type { DayPlanInsights } from "renderer/components/DailyPlan/types";
import { SECTION_LABEL_CLASS } from "../../../../constants";

/** Workspaces that ran sessions today without a goal; each opens its workspace. */
export function UnplannedWork({
	workspaces,
	onOpen,
}: {
	workspaces: DayPlanInsights["activity"]["unplanned"];
	onOpen: (workspaceId: string) => void;
}) {
	return (
		<section className="space-y-2">
			<div className={SECTION_LABEL_CLASS}>
				计划外
				<span className="font-normal text-muted-foreground/60">
					今天有会话、但没关联目标的工作区
				</span>
			</div>
			<div className="flex flex-wrap gap-1.5">
				{workspaces.map((workspace) => (
					<button
						key={workspace.workspaceId}
						type="button"
						title={workspace.name}
						onClick={() => onOpen(workspace.workspaceId)}
						className="inline-flex max-w-[260px] items-center gap-1.5 rounded-md bg-foreground/[0.04] px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
					>
						<span className="truncate">{workspace.name}</span>
						<span className="shrink-0 tabular-nums text-muted-foreground/60">
							{workspace.sessions.length}
						</span>
					</button>
				))}
			</div>
		</section>
	);
}
