import {
	activeMembers,
	type Issue,
	issueStatus,
	type Room,
	type Stance,
	type StanceLine,
	unbackedFlip,
} from "@superset/host-service/discussion-rooms";
import { cn } from "@superset/ui/utils";
import { useState } from "react";
import { LuChevronDown, LuListChecks, LuTriangleAlert } from "react-icons/lu";

const STANCE_STYLE: Record<Stance, string> = {
	支持: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
	反对: "bg-red-500/15 text-red-700 dark:text-red-300",
	修正: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
};

const STATUS_TEXT = { agreed: "已一致", rejected: "已否决", open: "未一致" };
const STATUS_STYLE = {
	agreed: "text-emerald-700 dark:text-emerald-300",
	rejected: "text-muted-foreground",
	open: "text-amber-700 dark:text-amber-300",
};

/** A speech's 表态, as small chips under it. */
export function StanceChips({ lines }: { lines: StanceLine[] }) {
	return (
		<div className="mt-1.5 flex flex-wrap gap-1">
			{lines.map((line, i) =>
				line.issue === null ? (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: lines never reorder
						key={i}
						className="max-w-full truncate rounded bg-primary/10 px-1.5 py-px text-primary text-xs"
						title={line.text}
					>
						新议题：{line.text}
					</span>
				) : (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: lines never reorder
						key={i}
						className={cn(
							"rounded px-1.5 py-px text-xs",
							STANCE_STYLE[line.stance],
						)}
						title={[line.reason, line.basis].filter(Boolean).join(" · ")}
					>
						#{line.issue} {line.stance}
					</span>
				),
			)}
		</div>
	);
}

/** Every issue raised so far, with who stands where; collapsed to one line by default. */
export function IssueList({ room }: { room: Room }) {
	const [open, setOpen] = useState(false);
	const issues = room.issues ?? [];
	if (issues.length === 0) return null;
	const members = activeMembers(room);
	const ids = members.map((m) => m.id);
	const openCount = issues.filter((i) => issueStatus(i, ids) === "open").length;
	return (
		<div className="mt-2 rounded-md border bg-muted/30">
			<button
				type="button"
				className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-xs"
				onClick={() => setOpen((o) => !o)}
				aria-expanded={open}
			>
				<LuListChecks className="size-3.5 text-muted-foreground" />
				<span className="font-medium">分歧清单</span>
				<span className="text-muted-foreground">
					{openCount > 0
						? `${openCount} 个未一致 / 共 ${issues.length} 个`
						: `${issues.length} 个议题都已定下`}
				</span>
				<LuChevronDown
					className={cn(
						"ml-auto size-3.5 text-muted-foreground transition-transform",
						open && "rotate-180",
					)}
				/>
			</button>
			{open && (
				<ol className="max-h-64 space-y-2 overflow-y-auto border-t px-3 py-2">
					{issues.map((issue) => (
						<IssueRow key={issue.id} issue={issue} room={room} ids={ids} />
					))}
				</ol>
			)}
		</div>
	);
}

function IssueRow({
	issue,
	room,
	ids,
}: {
	issue: Issue;
	room: Room;
	ids: string[];
}) {
	const status = issueStatus(issue, ids);
	const name = (id: string) =>
		room.members.find((m) => m.id === id)?.nickname ?? "?";
	return (
		<li className="text-xs">
			<div className="flex items-start gap-1.5">
				<span className="shrink-0 text-muted-foreground">#{issue.id}</span>
				<span className="min-w-0 flex-1 break-words">{issue.text}</span>
				<span className={cn("shrink-0", STATUS_STYLE[status])}>
					{STATUS_TEXT[status]}
				</span>
			</div>
			<div className="mt-1 flex flex-wrap gap-1 pl-5">
				{ids.map((id) => {
					const s = issue.stances[id];
					if (!s)
						return (
							<span
								key={id}
								className="rounded bg-muted px-1.5 py-px text-muted-foreground"
							>
								{name(id)} 未表态
							</span>
						);
					const turned = s.was ? `（原来${s.was}）` : "";
					return (
						<span
							key={id}
							className={cn(
								"flex items-center gap-0.5 rounded px-1.5 py-px",
								STANCE_STYLE[s.stance],
							)}
							title={[s.reason, s.basis].filter(Boolean).join(" · ")}
						>
							{name(id)} {s.stance}
							{turned}
							{unbackedFlip(s) && (
								<LuTriangleAlert
									className="size-3"
									aria-label="改了立场，但没有给出证据"
								/>
							)}
						</span>
					);
				})}
			</div>
		</li>
	);
}
