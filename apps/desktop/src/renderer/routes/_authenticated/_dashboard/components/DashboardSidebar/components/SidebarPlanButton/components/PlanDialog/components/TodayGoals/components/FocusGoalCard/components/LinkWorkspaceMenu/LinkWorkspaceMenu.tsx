import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@superset/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@superset/ui/popover";
import { type ReactNode, useState } from "react";
import { LuPlus } from "react-icons/lu";
import {
	lastActiveText,
	type PlanWorkspace,
} from "renderer/components/DailyPlan/utils/goalWorkspaces";

const searchText = (ws: PlanWorkspace) =>
	[ws.name, ws.branch, ws.projectName, ws.id].filter(Boolean).join(" ");

const matches = (value: string, search: string) =>
	search
		.toLowerCase()
		.split(/\s+/)
		.every((word) => value.toLowerCase().includes(word))
		? 1
		: 0;

/** Picks a workspace to link to a goal, those that ran off the plan today first, or starts a new one. */
export function LinkWorkspaceMenu({
	children,
	workspaces,
	unplannedIds,
	onLink,
	onCreate,
}: {
	children: ReactNode;
	workspaces: PlanWorkspace[];
	unplannedIds: ReadonlySet<string>;
	onLink: (workspace: { id: string; name: string }) => void;
	onCreate: () => void;
}) {
	const [open, setOpen] = useState(false);
	const recent = [...workspaces].sort(
		(a, b) => (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0),
	);
	const groups = [
		{
			heading: "今天跑过，还没归到目标",
			items: recent.filter((ws) => unplannedIds.has(ws.id)),
		},
		{
			heading: "最近用过",
			items: recent.filter((ws) => !unplannedIds.has(ws.id)),
		},
	];
	return (
		<Popover modal open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>{children}</PopoverTrigger>
			<PopoverContent align="start" className="w-80 p-0">
				<Command filter={matches}>
					<CommandInput placeholder="搜工作区名、分支或项目" />
					<CommandList className="max-h-64">
						<CommandEmpty>没有匹配的工作区</CommandEmpty>
						{groups.map(({ heading, items }) =>
							items.length > 0 ? (
								<CommandGroup key={heading} heading={heading}>
									{items.map((ws) => (
										<CommandItem
											key={ws.id}
											value={searchText(ws)}
											onSelect={() => {
												setOpen(false);
												onLink({ id: ws.id, name: ws.name || ws.branch });
											}}
											className="text-xs"
										>
											<span className="min-w-0 flex-1 truncate">
												{ws.name || ws.branch}
											</span>
											<span className="max-w-28 shrink-0 truncate text-[11px] text-muted-foreground">
												{ws.projectName ??
													lastActiveText(ws.lastActivityAt, Date.now())}
											</span>
										</CommandItem>
									))}
								</CommandGroup>
							) : null,
						)}
					</CommandList>
				</Command>
				<button
					type="button"
					onClick={() => {
						setOpen(false);
						onCreate();
					}}
					className="flex w-full items-center gap-2 border-t px-3 py-2 text-left text-xs text-foreground/90 transition-colors hover:bg-fill-hover"
				>
					<LuPlus className="size-3.5 text-muted-foreground" />
					新建工作区来做这个目标
				</button>
			</PopoverContent>
		</Popover>
	);
}
