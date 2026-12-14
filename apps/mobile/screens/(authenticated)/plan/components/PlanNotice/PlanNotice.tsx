import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";

/** A suggestion over the day's goals with the one action it asks for. */
export function PlanNotice({
	text,
	action,
	onPress,
}: {
	text: string;
	action: string;
	onPress: () => void;
}) {
	return (
		<View className="bg-secondary flex-row items-center gap-3 rounded-xl px-3 py-2.5">
			<Text className="flex-1 text-[13px]">{text}</Text>
			<Pressable
				onPress={onPress}
				hitSlop={8}
				className="bg-primary rounded-lg px-3 py-1.5"
			>
				<Text className="text-primary-foreground text-[13px] font-medium">
					{action}
				</Text>
			</Pressable>
		</View>
	);
}
