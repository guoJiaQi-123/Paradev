import { toast } from "@superset/ui/sonner";
import { cn } from "@superset/ui/utils";
import { LuCheck, LuCopy, LuFolder } from "react-icons/lu";
import { useCopyToClipboard } from "renderer/hooks/useCopyToClipboard";

export function SpaceRow({
	name,
	description,
	documentCount,
	active,
	onSelect,
}: {
	name: string;
	description?: string | null;
	documentCount: number;
	active: boolean;
	onSelect: () => void;
}) {
	const { copyToClipboard, copied } = useCopyToClipboard();
	const CopyIcon = copied ? LuCheck : LuCopy;
	const copyName = () =>
		copyToClipboard(name).then(
			() => toast.success("已复制空间名称", { description: name }),
			() => toast.error("复制失败"),
		);

	return (
		<div
			className={cn(
				"group/space relative flex w-full items-start gap-1.5 rounded-md px-2 py-1.5 transition-colors",
				active ? "bg-accent text-foreground" : "hover:bg-muted/60",
			)}
		>
			<button
				type="button"
				onClick={onSelect}
				title={description ? `${name}\n${description}` : name}
				aria-current={active ? "true" : undefined}
				className="flex min-w-0 flex-1 items-start gap-2 text-left after:absolute after:inset-0 after:rounded-md"
			>
				<LuFolder
					className={cn(
						"mt-0.5 size-3.5 shrink-0",
						active ? "text-highlight" : "text-muted-foreground",
					)}
				/>
				<span className="flex min-w-0 flex-1 flex-col">
					<span className={cn("truncate text-xs", active && "font-medium")}>
						{name}
					</span>
					{description && (
						<span className="truncate text-[11px] text-muted-foreground">
							{description}
						</span>
					)}
				</span>
			</button>
			<button
				type="button"
				onClick={() => void copyName()}
				title="复制空间名称"
				aria-label={`复制空间名称「${name}」`}
				className={cn(
					"relative z-10 -my-0.5 flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-opacity hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 group-hover/space:opacity-100",
					!active && !copied && "opacity-0",
				)}
			>
				<CopyIcon className="size-3" />
			</button>
			<span className="mt-0.5 shrink-0 text-[11px] text-muted-foreground tabular-nums">
				{documentCount}
			</span>
		</div>
	);
}
