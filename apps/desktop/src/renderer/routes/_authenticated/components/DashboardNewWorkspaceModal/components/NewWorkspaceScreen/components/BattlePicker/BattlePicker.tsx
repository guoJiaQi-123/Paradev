import { Popover, PopoverContent, PopoverTrigger } from "@superset/ui/popover";
import { cn } from "@superset/ui/utils";
import { LuCheck, LuSwords, LuX } from "react-icons/lu";
import { PILL_TRIGGER_CLASS } from "renderer/routes/_authenticated/components/AgentComposer/constants";

export const MAX_BATTLE_MODELS = 6;

export interface BattleChoice {
	agentId: string;
	/** Null runs the agent's default model. */
	modelId: string | null;
}

interface BattleAgent {
	id: string;
	label: string;
}

/** Adds or removes a choice, keeping pick order and the cap. */
export function toggleBattleChoice(
	value: readonly BattleChoice[],
	choice: BattleChoice,
): BattleChoice[] {
	const has = (c: BattleChoice) =>
		c.agentId === choice.agentId && c.modelId === choice.modelId;
	if (value.some(has)) return value.filter((c) => !has(c));
	return value.length >= MAX_BATTLE_MODELS ? [...value] : [...value, choice];
}

/**
 * Model battle: tick two or more models and the prompt goes to each of them,
 * side by side in one tab of the new session.
 */
export function BattlePicker({
	agents,
	modelsOf,
	value,
	onChange,
}: {
	agents: readonly BattleAgent[];
	modelsOf: (agentId: string) => readonly { id: string; label: string }[];
	value: readonly BattleChoice[];
	onChange: (next: BattleChoice[]) => void;
}) {
	const isOn = value.length >= 2;
	const isFull = value.length >= MAX_BATTLE_MODELS;
	const isPicked = (choice: BattleChoice) =>
		value.some(
			(c) => c.agentId === choice.agentId && c.modelId === choice.modelId,
		);

	return (
		<div className="flex items-center">
			<Popover>
				<PopoverTrigger asChild>
					<button
						type="button"
						title="把同一个任务同时交给几个模型，在一个标签页里并排看"
						className={cn(
							PILL_TRIGGER_CLASS,
							isOn &&
								"bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary",
						)}
					>
						<LuSwords className="size-3.5 shrink-0" />
						{isOn ? `对战 · ${value.length} 个模型` : "对战"}
					</button>
				</PopoverTrigger>
				<PopoverContent align="end" className="w-72 p-0">
					<div className="border-b px-3 py-2">
						<p className="text-sm font-medium">模型对战</p>
						<p className="mt-0.5 text-xs text-muted-foreground">
							选 2–{MAX_BATTLE_MODELS}{" "}
							个模型，同一个任务同时发给它们，在一个标签页里并排显示。它们共用这个会话的文件夹，改代码的任务可能互相覆盖。
						</p>
					</div>
					<div className="max-h-80 overflow-y-auto p-1">
						{agents.map((agent) => {
							const models = modelsOf(agent.id);
							const rows =
								models.length > 0
									? models.map((model) => ({
											modelId: model.id as string | null,
											label: model.label,
										}))
									: [{ modelId: null, label: "默认模型" }];
							return (
								<div key={agent.id} className="py-1">
									<p className="px-2 pb-1 text-[11px] font-medium text-muted-foreground">
										{agent.label}
									</p>
									{rows.map((row) => {
										const choice = { agentId: agent.id, modelId: row.modelId };
										const picked = isPicked(choice);
										return (
											<button
												key={row.modelId ?? "default"}
												type="button"
												aria-pressed={picked}
												disabled={!picked && isFull}
												onClick={() =>
													onChange(toggleBattleChoice(value, choice))
												}
												className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-fill-hover disabled:cursor-not-allowed disabled:opacity-50"
											>
												<span
													className={cn(
														"flex size-4 shrink-0 items-center justify-center rounded border",
														picked
															? "border-primary bg-primary text-primary-foreground"
															: "border-border",
													)}
												>
													{picked && <LuCheck className="size-3" />}
												</span>
												<span className="truncate">{row.label}</span>
											</button>
										);
									})}
								</div>
							);
						})}
					</div>
					<div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
						<span>
							{value.length < 2
								? `已选 ${value.length} 个，至少选 2 个`
								: `已选 ${value.length} 个`}
							{isFull && "（已达上限）"}
						</span>
						{value.length > 0 && (
							<button
								type="button"
								onClick={() => onChange([])}
								className="hover:text-foreground"
							>
								清空
							</button>
						)}
					</div>
				</PopoverContent>
			</Popover>
			{isOn && (
				<button
					type="button"
					aria-label="退出对战"
					title="退出对战"
					onClick={() => onChange([])}
					className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-fill-hover hover:text-foreground"
				>
					<LuX className="size-3.5" />
				</button>
			)}
		</div>
	);
}
