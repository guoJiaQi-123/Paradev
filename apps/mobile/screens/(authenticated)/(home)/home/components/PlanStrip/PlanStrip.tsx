import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Pressable } from "react-native";
import { Text } from "@/components/ui/text";
import { fetchDayPlan } from "@/lib/daily-plan";
import { planStripText } from "./utils/planStripText";

/** Today's plan in one tappable line over Home's list; nothing until it has loaded. */
export function PlanStrip() {
	const router = useRouter();
	const { data } = useQuery({
		queryKey: ["daily-plan", "today"],
		queryFn: () => fetchDayPlan(null),
		staleTime: 60_000,
		refetchInterval: 5 * 60_000,
	});
	if (!data) return null;
	return (
		<Pressable
			onPress={() => router.push("/(authenticated)/plan")}
			accessibilityRole="button"
			className="bg-secondary mx-4 mb-2 flex-row items-center rounded-xl px-3 py-2.5"
		>
			<Text className="flex-1 text-[14px]">
				{planStripText(data, Date.now())}
			</Text>
			<Text className="text-muted-foreground text-[16px]">›</Text>
		</Pressable>
	);
}
