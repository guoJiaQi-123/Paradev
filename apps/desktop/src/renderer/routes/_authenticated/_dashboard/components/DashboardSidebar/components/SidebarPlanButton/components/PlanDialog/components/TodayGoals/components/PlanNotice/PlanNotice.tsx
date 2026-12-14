export function PlanNotice({
	text,
	action,
	disabled,
	onClick,
}: {
	text: string;
	action: string;
	disabled: boolean;
	onClick: () => void;
}) {
	return (
		<div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/20 bg-amber-500/[0.05] py-1 pr-1 pl-3 text-xs">
			<span className="text-foreground/90">{text}</span>
			<button
				type="button"
				disabled={disabled}
				onClick={onClick}
				className="shrink-0 rounded-md px-2 py-1 font-medium text-amber-700 dark:text-amber-300 transition-colors hover:bg-amber-500/15 disabled:opacity-50"
			>
				{action}
			</button>
		</div>
	);
}
