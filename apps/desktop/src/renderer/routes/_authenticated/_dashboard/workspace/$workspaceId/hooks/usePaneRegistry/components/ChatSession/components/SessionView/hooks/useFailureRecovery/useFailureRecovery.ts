import { CONTINUE_PROMPT } from "@superset/chat/core";
import type { SessionConfigOption, UserContent } from "@superset/chat/protocol";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
	AgentSignIn,
	TurnFailureActions,
} from "../../../../providers/TurnFailureActionsProvider";
import type { AccountSwitch } from "../../../UsageAccountMenu";

const CONTINUE: UserContent[] = [{ type: "text", text: CONTINUE_PROMPT }];

export function useFailureRecovery({
	agentBusy = false,
	accountSwitch,
	blocked,
	canSwitchAgent = false,
	configOptions,
	manualSignIn,
	openAgentSettings,
	agentSignIn,
	lastPrompt,
	onRestartAndContinue,
	onRestartWithModel,
	onStartNewChat,
	openModelPicker,
	sendPrompt,
	setConfigOption,
}: {
	/** A turn runs or prompts wait, so a restart now would lose work. */
	agentBusy?: boolean;
	accountSwitch?: AccountSwitch | undefined;
	blocked: boolean;
	canSwitchAgent?: boolean;
	configOptions: SessionConfigOption[] | undefined;
	manualSignIn?: boolean;
	openAgentSettings?: () => void;
	agentSignIn?: AgentSignIn;
	/** Resent after a restart for a sign-in: the agent never ran it. */
	lastPrompt?: string;
	onRestartAndContinue?: ((prompt: string) => Promise<boolean>) | undefined;
	/** Relaunches the agent on a model it does not list yet. */
	onRestartWithModel?: ((modelId: string) => void) | undefined;
	onStartNewChat?: (() => Promise<boolean>) | undefined;
	openModelPicker: () => void;
	sendPrompt: (content: UserContent[]) => unknown;
	setConfigOption: (
		configId: string,
		value: string,
		options?: { confirm?: boolean },
	) => Promise<void>;
}) {
	const continueAfterModelPick = useRef(false);
	const modelForRestart = useRef<string | null>(null);
	const [dismissed, setDismissedSet] = useState<ReadonlySet<string>>(
		() => new Set(),
	);
	const continueTask = useCallback(() => {
		sendPrompt(CONTINUE);
	}, [sendPrompt]);

	const onSetConfigOption = useCallback(
		(configId: string, value: string) => {
			const option = configOptions?.find((entry) => entry.id === configId);
			const isModel = option?.category === "model";
			if (isModel) modelForRestart.current = null;
			if (
				isModel &&
				onRestartWithModel &&
				!option.options.some((entry) => entry.id === value)
			) {
				continueAfterModelPick.current = false;
				if (agentBusy) modelForRestart.current = value;
				else onRestartWithModel(value);
				return;
			}
			if (!isModel || !continueAfterModelPick.current) {
				void setConfigOption(configId, value);
				return;
			}
			continueAfterModelPick.current = false;
			void setConfigOption(configId, value, { confirm: true }).then(
				continueTask,
				() => undefined,
			);
		},
		[
			setConfigOption,
			configOptions,
			continueTask,
			onRestartWithModel,
			agentBusy,
		],
	);
	useEffect(() => {
		const next = modelForRestart.current;
		if (agentBusy || !next || !onRestartWithModel) return;
		modelForRestart.current = null;
		onRestartWithModel(next);
	}, [agentBusy, onRestartWithModel]);
	const onModelPickerOpenChange = useCallback((open: boolean) => {
		if (!open) continueAfterModelPick.current = false;
	}, []);

	const setDismissed = useCallback(
		(turnId: string, next: boolean) =>
			setDismissedSet((previous) => {
				const updated = new Set(previous);
				if (next) updated.add(turnId);
				else updated.delete(turnId);
				return updated;
			}),
		[],
	);
	const canChangeModel =
		(canSwitchAgent && configOptions !== undefined) ||
		configOptions?.some(
			(option) => option.category === "model" && option.options.length > 1,
		) === true;
	const failureActions = useMemo<TurnFailureActions>(
		() => ({
			blocked,
			continueTask,
			...(canChangeModel
				? {
						changeModel: () => {
							continueAfterModelPick.current = true;
							openModelPicker();
						},
					}
				: {}),
			...(onRestartAndContinue
				? {
						restartAndContinue: () =>
							onRestartAndContinue(lastPrompt ?? CONTINUE_PROMPT),
					}
				: {}),
			...(onStartNewChat ? { startNewChat: onStartNewChat } : {}),
			...(manualSignIn ? { manualSignIn, openAgentSettings } : {}),
			...(agentSignIn ? { agentSignIn } : {}),
			...(accountSwitch ? { accountSwitch } : {}),
			dismissed,
			setDismissed,
		}),
		[
			blocked,
			continueTask,
			canChangeModel,
			openModelPicker,
			onRestartAndContinue,
			lastPrompt,
			onStartNewChat,
			manualSignIn,
			openAgentSettings,
			agentSignIn,
			accountSwitch,
			dismissed,
			setDismissed,
		],
	);
	return { failureActions, onSetConfigOption, onModelPickerOpenChange };
}
