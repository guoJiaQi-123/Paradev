import { cn } from "@superset/ui/utils";
import { Pencil } from "lucide-react";
import { useRef, useState } from "react";

/**
 * Subtask title with inline rename: double-click the text (or the hover pencil) to edit.
 * Enter / blur saves, Esc cancels; an empty or unchanged title keeps the old one.
 * The pencil shows on hover of the nearest `group/sub` ancestor.
 */
export function EditableSubtaskTitle({
	title,
	className,
	onSave,
	onEditingChange,
}: {
	title: string;
	className?: string;
	onSave: (title: string) => void;
	onEditingChange?: (editing: boolean) => void;
}) {
	const [draft, setDraft] = useState<string | null>(null);
	// Enter/Esc already closed the editor; ignore the blur fired while the input unmounts.
	const closedRef = useRef(false);

	const open = () => {
		closedRef.current = false;
		setDraft(title);
		onEditingChange?.(true);
	};
	const close = (save: boolean) => {
		if (closedRef.current) return;
		closedRef.current = true;
		const next = draft?.trim();
		if (save && next && next !== title) onSave(next);
		setDraft(null);
		onEditingChange?.(false);
	};

	if (draft !== null) {
		return (
			<input
				type="text"
				// biome-ignore lint/a11y/noAutofocus: the input only appears after the user explicitly asks to edit
				autoFocus
				value={draft}
				onChange={(e) => setDraft(e.target.value)}
				onBlur={() => close(true)}
				onKeyDown={(e) => {
					if (e.key === "Enter" && !e.nativeEvent.isComposing) {
						e.preventDefault();
						close(true);
					} else if (e.key === "Escape") {
						e.preventDefault();
						close(false);
					}
				}}
				aria-label="编辑子目标"
				className="min-w-0 flex-1 rounded border border-border/60 bg-background px-1.5 text-foreground outline-none focus:border-ring"
			/>
		);
	}

	return (
		<>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: double-click is a mouse shortcut; the pencil button is the keyboard-accessible path */}
			<span
				onDoubleClick={open}
				title="双击编辑"
				className={cn("min-w-0 flex-1 cursor-text", className)}
			>
				{title}
			</span>
			<button
				type="button"
				aria-label="编辑子目标"
				onClick={open}
				className="shrink-0 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover/sub:opacity-100"
			>
				<Pencil className="size-3" />
			</button>
		</>
	);
}
