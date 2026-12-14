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
		<div className="flex items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-500/8 px-2.5 py-2 text-xs">
			<span className="text-foreground/90">{text}</span>
			<button
				type="button"
				disabled={disabled}
				onClick={onClick}
				className="shrink-0 rounded bg-amber-500/20 px-2 py-0.5 font-medium text-amber-300 transition-colors hover:bg-amber-500/30 disabled:opacity-50"
			>
				{action}
			</button>
		</div>
	);
}
