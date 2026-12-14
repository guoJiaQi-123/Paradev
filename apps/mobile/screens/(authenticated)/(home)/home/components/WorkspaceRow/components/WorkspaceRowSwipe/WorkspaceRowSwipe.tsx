import { useLingui } from "@lingui/react/macro";
import * as Haptics from "expo-haptics";
import { useRef, useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import ReanimatedSwipeable, {
	type SwipeableMethods,
	SwipeDirection,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, {
	type SharedValue,
	useAnimatedReaction,
	useAnimatedStyle,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { rowClosed, rowOpening } from "./utils/openRow";
import type {
	SwipeAction,
	WorkspaceRowSwipeComponent,
} from "./WorkspaceRowSwipe.types";

const BUTTON_WIDTH = 80;
/** How far right, as a part of the row's width, a release must be to run the full-swipe action. */
const FULL_SWIPE = 0.35;
const UNARMED_COLOR = "#8E8E93";

const tick = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

export const WorkspaceRowSwipe: WorkspaceRowSwipeComponent = ({
	enabled,
	fullSwipe,
	buttons,
	children,
}) => {
	const { t } = useLingui();
	const ref = useRef<SwipeableMethods>(null);
	const [open, setOpen] = useState(false);
	const { width } = useWindowDimensions();
	if (!enabled) return children;

	const close = () => ref.current?.close();
	return (
		<ReanimatedSwipeable
			ref={ref}
			leftThreshold={width * FULL_SWIPE}
			rightThreshold={BUTTON_WIDTH / 2}
			overshootLeft={false}
			overshootRight={false}
			renderLeftActions={(progress) => (
				<FullSwipePanel action={fullSwipe} progress={progress} width={width} />
			)}
			renderRightActions={() => (
				<View className="flex-row">
					{buttons.map((button) => (
						<SwipeButton
							key={button.label}
							action={button}
							onPress={() => {
								close();
								button.onPress();
							}}
						/>
					))}
				</View>
			)}
			onSwipeableOpenStartDrag={() => {
				if (ref.current) rowOpening(ref.current);
			}}
			onSwipeableWillOpen={() => setOpen(true)}
			onSwipeableOpen={(direction) => {
				if (direction !== SwipeDirection.RIGHT) return;
				fullSwipe.onPress();
				requestAnimationFrame(() => ref.current?.reset());
				setOpen(false);
			}}
			onSwipeableClose={() => {
				setOpen(false);
				if (ref.current) rowClosed(ref.current);
			}}
		>
			{children}
			{open ? (
				<Pressable
					style={StyleSheet.absoluteFill}
					onPress={close}
					accessibilityRole="button"
					accessibilityLabel={t({ message: "Close" })}
				/>
			) : null}
		</ReanimatedSwipeable>
	);
};

function FullSwipePanel({
	action,
	progress,
	width,
}: {
	action: SwipeAction;
	progress: SharedValue<number>;
	width: number;
}) {
	useAnimatedReaction(
		() => progress.value >= FULL_SWIPE,
		(armed, wasArmed) => {
			if (armed && wasArmed === false) scheduleOnRN(tick);
		},
	);
	const style = useAnimatedStyle(() => ({
		backgroundColor:
			progress.value >= FULL_SWIPE ? action.color : UNARMED_COLOR,
	}));
	return (
		<Animated.View
			style={[{ width }, style]}
			className="flex-row items-center gap-2 pl-6"
		>
			<Icon as={action.icon} className="size-5 text-white" />
			<Text className="text-[14px] font-medium text-white">{action.label}</Text>
		</Animated.View>
	);
}

function SwipeButton({
	action,
	onPress,
}: {
	action: SwipeAction;
	onPress: () => void;
}) {
	return (
		<Pressable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityLabel={action.label}
			style={{ width: BUTTON_WIDTH, backgroundColor: action.color }}
			className="items-center justify-center gap-1 px-1"
		>
			<Icon as={action.icon} className="size-5 text-white" />
			<Text className="text-center text-[12px] text-white" numberOfLines={2}>
				{action.label}
			</Text>
		</Pressable>
	);
}
