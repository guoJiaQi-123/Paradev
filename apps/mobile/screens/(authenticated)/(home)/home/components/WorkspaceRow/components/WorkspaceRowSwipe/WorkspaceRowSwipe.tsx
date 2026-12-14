import { useLingui } from "@lingui/react/macro";
import { useRef, useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import ReanimatedSwipeable, {
	type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { rowClosed, rowOpening } from "./utils/openRow";
import type {
	SwipeAction,
	WorkspaceRowSwipeComponent,
} from "./WorkspaceRowSwipe.types";

const BUTTON_WIDTH = 80;

export const WorkspaceRowSwipe: WorkspaceRowSwipeComponent = ({
	enabled,
	leading,
	trailing,
	children,
}) => {
	const { t } = useLingui();
	const ref = useRef<SwipeableMethods>(null);
	const [open, setOpen] = useState(false);
	if (!enabled) return children;

	const close = () => ref.current?.close();
	const renderActions =
		(actions: SwipeAction[]) => (progress: SharedValue<number>) => (
			<SwipeButtons actions={actions} progress={progress} close={close} />
		);
	return (
		<ReanimatedSwipeable
			ref={ref}
			leftThreshold={BUTTON_WIDTH / 2}
			rightThreshold={BUTTON_WIDTH / 2}
			overshootLeft={false}
			overshootRight={false}
			renderLeftActions={renderActions(leading)}
			renderRightActions={renderActions(trailing)}
			onSwipeableOpenStartDrag={() => {
				if (ref.current) rowOpening(ref.current);
			}}
			onSwipeableWillOpen={() => setOpen(true)}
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

/** Hidden while the row is closed, so the colors do not show at its rounded corners. */
function SwipeButtons({
	actions,
	progress,
	close,
}: {
	actions: SwipeAction[];
	progress: SharedValue<number>;
	close: () => void;
}) {
	const style = useAnimatedStyle(() => ({
		opacity: progress.value > 0 ? 1 : 0,
	}));
	return (
		<Animated.View style={style} className="flex-row">
			{actions.map((action) => (
				<Pressable
					key={action.label}
					onPress={() => {
						close();
						action.onPress();
					}}
					accessibilityRole="button"
					accessibilityLabel={action.label}
					style={{ width: BUTTON_WIDTH, backgroundColor: action.color }}
					className="items-center justify-center gap-1 px-1"
				>
					<Icon as={action.icon} className="size-5 text-white" />
					<Text
						className="text-center text-[12px] text-white"
						numberOfLines={2}
					>
						{action.label}
					</Text>
				</Pressable>
			))}
		</Animated.View>
	);
}
