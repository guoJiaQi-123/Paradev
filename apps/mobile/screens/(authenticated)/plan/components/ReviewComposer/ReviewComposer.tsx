import { useEffect, useRef, useState } from "react";
import {
	Pressable,
	TextInput,
	type TextInputInstance,
	View,
} from "react-native";
import { Text } from "@/components/ui/text";
import { useTheme } from "@/hooks/useTheme";

/**
 * The day's review from its draft: what was done comes filled in from the
 * plan and the sessions; the person adds a line of what they learned or
 * will change.
 */
export function ReviewComposer({
	draft,
	focus,
	onSubmit,
}: {
	draft: string[];
	/** Opened from the evening card: start typing the line. */
	focus: boolean;
	onSubmit: (review: { done: string[]; learned: string; next: string }) => void;
}) {
	const theme = useTheme();
	const draftText = draft.join("\n");
	const [done, setDone] = useState<string | null>(null);
	const [learned, setLearned] = useState("");
	const [next, setNext] = useState("");
	const learnedRef = useRef<TextInputInstance>(null);
	useEffect(() => {
		if (focus) learnedRef.current?.focus();
	}, [focus]);

	const input = "bg-card border-border rounded-xl border p-3 text-[15px]";
	const style = { color: theme.foreground };
	const doneText = done ?? draftText;
	return (
		<View className="gap-2">
			<Text className="text-muted-foreground text-xs">
				做了什么（按今天的会话整理好了，可以改）
			</Text>
			<TextInput
				className={`${input} min-h-24`}
				style={{ ...style, textAlignVertical: "top" }}
				multiline
				value={doneText}
				onChangeText={setDone}
				placeholder="今天还没有会话记录，可以自己写。"
				placeholderTextColor={theme.mutedForeground}
			/>
			<TextInput
				ref={learnedRef}
				className={input}
				style={style}
				value={learned}
				onChangeText={setLearned}
				placeholder="学到了（一句就行）"
				placeholderTextColor={theme.mutedForeground}
			/>
			<TextInput
				className={input}
				style={style}
				value={next}
				onChangeText={setNext}
				placeholder="下次改进"
				placeholderTextColor={theme.mutedForeground}
			/>
			<Pressable
				onPress={() => onSubmit({ done: doneText.split("\n"), learned, next })}
				className="bg-primary items-center rounded-xl py-3"
			>
				<Text className="text-primary-foreground font-medium">保存复盘</Text>
			</Pressable>
		</View>
	);
}
