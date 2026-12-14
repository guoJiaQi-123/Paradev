import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "@superset/ui/dropdown-menu";
import { cn } from "@superset/ui/utils";
import { LuCheck, LuRepeat } from "react-icons/lu";
import {
	type PlanItem,
	type PlanSessionLine,
	PRIORITY_META,
	RECURRING_DAYS,
	RECURRING_OPTIONS,
	type RecurringFrequency,
	subtaskProgress,
} from "renderer/components/DailyPlan/types";

const SHOWN = 3;

/** A goal of today: a done box, its priority, the sessions its workspaces ran today, and a way to make it repeat. */
export function FocusGoalCard({
	item,
	sessions = [],
	disabled,
	onToggleDone,
	onMakeRecurring,
}: {
	item: PlanItem;
	sessions?: PlanSessionLine[];
	disabled: boolean;
	onToggleDone: () => void;
	onMakeRecurring: (frequency: RecurringFrequency) => void;
}) {
	const done = item.status === "done";
	const priority = PRIORITY_META[item.priority];
	const subtasks = subtaskProgress(item);
	const lines = [
		...new Map(
			sessions.map((session) => [
				`${session.workspace}\n${session.title}`,
				session,
			]),
		),
	];
	return (
		<div
			className={cn(
				"group flex items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors",
				done
					? "border-emerald-500/20 bg-emerald-500/[0.04]"
					: "border-border/60",
			)}
		>
			<button
				type="button"
				aria-label={done ? "标为未完成" : "标为完成"}
				aria-pressed={done}
				disabled={disabled}
				onClick={onToggleDone}
				className={cn(
					"mt-px flex size-4 shrink-0 items-center justify-center rounded border transition-colors disabled:opacity-50",
					done
						? "border-emerald-500 bg-emerald-500 text-white"
						: "border-muted-foreground/50 hover:border-foreground",
				)}
			>
				{done ? <LuCheck className="size-3" /> : null}
			</button>
			<div className="min-w-0 flex-1">
				<div className="flex items-center gap-2">
					<span
						className={cn(
							"min-w-0 flex-1 truncate text-[13px] font-medium text-foreground",
							done &&
								"font-normal text-muted-foreground line-through decoration-muted-foreground/50",
						)}
						title={item.title}
					>
						{item.title}
					</span>
					{subtasks.total > 0 ? (
						<span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
							子任务 {subtasks.done}/{subtasks.total}
						</span>
					) : null}
					<span
						title={priority.label}
						className={cn(
							"shrink-0 rounded border px-1 text-[10px] font-medium leading-4",
							priority.badgeClass,
							done && "opacity-50",
						)}
					>
						{item.priority}
					</span>
					{item.recurringId ? (
						<span
							title={item.source || "周期任务"}
							className="flex size-5 shrink-0 items-center justify-center text-sky-700 dark:text-sky-400"
						>
							<LuRepeat className="size-3" />
						</span>
					) : (
						<DropdownMenu>
							<DropdownMenuTrigger
								disabled={disabled}
								aria-label="设为周期任务"
								title="设为周期任务"
								className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 disabled:opacity-0"
							>
								<LuRepeat className="size-3" />
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end" className="w-44">
								<DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
									设为周期任务 · 之后 {RECURRING_DAYS} 天
								</DropdownMenuLabel>
								{RECURRING_OPTIONS.map((option) => (
									<DropdownMenuItem
										key={option.value}
										onSelect={() => onMakeRecurring(option.value)}
									>
										{option.label}
									</DropdownMenuItem>
								))}
							</DropdownMenuContent>
						</DropdownMenu>
					)}
				</div>
				{lines.length > 0 ? (
					<ul className="mt-1.5 space-y-0.5">
						{lines.slice(0, SHOWN).map(([key, session]) => (
							<li
								key={key}
								className="flex items-center gap-2 text-xs text-muted-foreground"
								title={`${session.workspace} · ${session.title}`}
							>
								<span
									className={cn(
										"size-1.5 shrink-0 rounded-full",
										session.running
											? "bg-emerald-400 motion-safe:animate-pulse"
											: "bg-emerald-500/40",
									)}
								/>
								<span
									className={cn(
										"min-w-0 truncate",
										session.running && "text-foreground/90",
									)}
								>
									{session.title}
								</span>
								<span className="shrink-0 tabular-nums text-muted-foreground/60">
									{session.running ? "进行中" : `${session.turns} 轮`}
								</span>
							</li>
						))}
						{lines.length > SHOWN ? (
							<li className="pl-3.5 text-[11px] text-muted-foreground/60">
								还有 {lines.length - SHOWN} 个会话
							</li>
						) : null}
					</ul>
				) : done ? null : (
					<div className="mt-1 text-xs text-muted-foreground/60">
						今天还没有会话
					</div>
				)}
			</div>
		</div>
	);
}
