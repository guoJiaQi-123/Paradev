import { Button } from "@superset/ui/button";
import { Textarea } from "@superset/ui/textarea";
import { type KeyboardEvent, useId } from "react";
import type { TodayPlan } from "renderer/components/DailyPlan/hooks/useTodayPlan";
import { SECTION_LABEL_CLASS } from "../../constants";

const FIELD_CLASS =
	"min-h-[72px] max-h-[220px] flex-1 resize-none bg-background/60 text-[13px] leading-relaxed md:text-[13px]";

/** Today's review: what got done, drafted from the sessions, plus two optional notes. */
export function ReviewPanel({
	plan,
	busy,
	learned,
	next,
	onLearnedChange,
	onNextChange,
	onSave,
}: {
	plan: TodayPlan;
	busy: boolean;
	learned: string;
	next: string;
	onLearnedChange: (value: string) => void;
	onNextChange: (value: string) => void;
	onSave: () => void;
}) {
	const fieldId = useId();
	const review = plan.day.reviewNote?.trim() ?? "";
	const draft = plan.reviewDraft;
	const canSave =
		!busy && (draft.length > 0 || !!learned.trim() || !!next.trim());
	const saveOnModEnter = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
		event.preventDefault();
		if (canSave) onSave();
	};

	return (
		<aside className="flex flex-col border-t bg-foreground/[0.025] md:min-h-0 md:border-t-0 md:border-l">
			<div className="flex flex-1 flex-col gap-5 px-6 py-6 md:min-h-0 md:overflow-y-auto">
				<div className={SECTION_LABEL_CLASS}>今日复盘</div>
				{review ? (
					<div className="space-y-3">
						<div className="whitespace-pre-line wrap-anywhere text-[13px] leading-relaxed text-foreground/90">
							{review}
						</div>
						<div className="text-[11px] text-emerald-700 dark:text-emerald-400">
							已保存，也写进了成长日志
						</div>
					</div>
				) : (
					<>
						<div className="space-y-1.5">
							<div className="flex items-baseline justify-between gap-2 text-[13px]">
								<span className="font-medium text-foreground/90">做了什么</span>
								{draft.length > 0 ? (
									<span className="text-[11px] text-muted-foreground/60">
										按今天的会话整理
									</span>
								) : null}
							</div>
							{draft.length > 0 ? (
								<ul className="space-y-1.5">
									{draft.map((line) => (
										<li
											key={line}
											className="flex gap-2 text-[13px] leading-relaxed text-muted-foreground"
										>
											<span className="mt-2 size-1 shrink-0 rounded-full bg-emerald-400/70" />
											<span className="min-w-0 wrap-anywhere">
												{line.replace(/^- /, "")}
											</span>
										</li>
									))}
								</ul>
							) : (
								<div className="text-xs text-muted-foreground">
									今天还没有会话记录，下面写两句也能存
								</div>
							)}
						</div>
						<div className="flex max-h-[248px] shrink-0 grow flex-col gap-1.5">
							<label
								htmlFor={`${fieldId}-learned`}
								className="block text-[13px] font-medium text-foreground/90"
							>
								学到了
							</label>
							<Textarea
								id={`${fieldId}-learned`}
								className={FIELD_CLASS}
								placeholder="可不填"
								value={learned}
								onChange={(event) => onLearnedChange(event.target.value)}
								onKeyDown={saveOnModEnter}
							/>
						</div>
						<div className="flex max-h-[248px] shrink-0 grow flex-col gap-1.5">
							<label
								htmlFor={`${fieldId}-next`}
								className="block text-[13px] font-medium text-foreground/90"
							>
								下次改进
							</label>
							<Textarea
								id={`${fieldId}-next`}
								className={FIELD_CLASS}
								placeholder="可不填"
								value={next}
								onChange={(event) => onNextChange(event.target.value)}
								onKeyDown={saveOnModEnter}
							/>
						</div>
					</>
				)}
			</div>
			{review ? null : (
				<div className="flex shrink-0 items-center justify-between gap-3 border-t px-6 py-3.5">
					<span className="text-[11px] text-muted-foreground/70">
						也会写进成长日志
					</span>
					<Button size="sm" disabled={!canSave} onClick={onSave}>
						保存复盘
						<span className="text-[11px] opacity-60">⌘↵</span>
					</Button>
				</div>
			)}
		</aside>
	);
}
