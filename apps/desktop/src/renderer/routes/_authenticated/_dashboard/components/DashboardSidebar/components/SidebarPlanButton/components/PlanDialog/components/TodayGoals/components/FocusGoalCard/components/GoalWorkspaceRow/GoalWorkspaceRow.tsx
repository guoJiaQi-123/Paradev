import { cn } from "@superset/ui/utils";
import { LuFolder, LuUnlink } from "react-icons/lu";
import type { PlanSessionLine } from "renderer/components/DailyPlan/types";
import {
	type GoalWorkspace,
	lastActiveText,
} from "renderer/components/DailyPlan/utils/goalWorkspaces";

const SHOWN_SESSIONS = 3;

const STATUS = {
	permission: {
		text: "等你确认",
		dot: "bg-amber-400 motion-safe:animate-pulse",
		className: "text-amber-700 dark:text-amber-400",
	},
	working: {
		text: "进行中",
		dot: "bg-emerald-400 motion-safe:animate-pulse",
		className: "text-emerald-700 dark:text-emerald-400",
	},
	failed: {
		text: "出错了",
		dot: "bg-red-500",
		className: "text-red-700 dark:text-red-400",
	},
	review: {
		text: "有新结果",
		dot: "bg-sky-500",
		className: "text-sky-700 dark:text-sky-400",
	},
} as const;

function quietText(workspace: GoalWorkspace): string {
	if (workspace.presence === "gone") return "已删除";
	if (workspace.presence === "archived") return "已归档";
	const turns = workspace.sessions.reduce((sum, { turns }) => sum + turns, 0);
	if (turns > 0) return `今天 ${turns} 轮`;
	return lastActiveText(workspace.lastActivityAt, Date.now());
}

/** A workspace of the goal and its chats of today; each opens where it says. */
export function GoalWorkspaceRow({
	workspace,
	disabled,
	onOpen,
	onUnlink,
}: {
	workspace: GoalWorkspace;
	disabled: boolean;
	onOpen: (session?: PlanSessionLine) => void;
	onUnlink: () => void;
}) {
	const { name, projectName, group, presence, sessions } = workspace;
	const status =
		presence === "live" && workspace.status ? STATUS[workspace.status] : null;
	const hidden = sessions.length - SHOWN_SESSIONS;
	return (
		<li>
			<div className="group/workspace relative -ml-1.5 rounded-md transition-colors focus-within:bg-fill-hover hover:bg-fill-hover">
				<button
					type="button"
					disabled={presence === "gone"}
					onClick={() => onOpen()}
					title={[name, projectName, group && `来自分组「${group}」`]
						.filter(Boolean)
						.join(" · ")}
					className="flex w-full min-w-0 items-center gap-2 rounded-md py-1 pr-7 pl-1.5 text-left text-xs disabled:cursor-default"
				>
					<span
						className={cn(
							"size-1.5 shrink-0 rounded-full",
							status?.dot ??
								(sessions.length > 0
									? "bg-emerald-500/40"
									: "bg-foreground/20"),
						)}
					/>
					{group ? (
						<LuFolder className="size-3 shrink-0 text-muted-foreground" />
					) : null}
					<span
						className={cn(
							"min-w-0 truncate",
							presence === "live"
								? "text-foreground/90"
								: "text-muted-foreground",
							presence === "gone" && "line-through",
						)}
					>
						{name}
					</span>
					<span
						className={cn(
							"ml-auto shrink-0 pl-2 text-[11px] tabular-nums",
							status?.className ?? "text-muted-foreground/70",
						)}
					>
						{status?.text ?? quietText(workspace)}
					</span>
				</button>
				{group ? null : (
					<button
						type="button"
						disabled={disabled}
						onClick={onUnlink}
						aria-label={`解除关联「${name}」`}
						title="解除关联"
						className="absolute top-1/2 right-1 flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/workspace:opacity-100"
					>
						<LuUnlink className="size-3" />
					</button>
				)}
			</div>
			{sessions.length > 0 ? (
				<ul className="ml-[2.5px] border-l border-border/70 pl-2.5">
					{sessions.slice(0, SHOWN_SESSIONS).map((session) => (
						<li key={session.terminalId}>
							<button
								type="button"
								onClick={() => onOpen(session)}
								title={`打开会话「${session.title}」`}
								className="flex w-full min-w-0 items-center gap-2 rounded-md py-0.5 pr-7 pl-1.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
							>
								<span className="min-w-0 truncate">{session.title}</span>
								{session.turns > 0 && sessions.length > 1 ? (
									<span className="ml-auto shrink-0 tabular-nums text-muted-foreground/60">
										{session.turns} 轮
									</span>
								) : null}
							</button>
						</li>
					))}
					{hidden > 0 ? (
						<li className="px-1.5 text-[11px] text-muted-foreground/60">
							还有 {hidden} 个会话
						</li>
					) : null}
				</ul>
			) : null}
		</li>
	);
}
