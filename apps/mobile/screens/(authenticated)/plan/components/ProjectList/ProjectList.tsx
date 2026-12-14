import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";
import type { PlanItem, SessionLine } from "@/lib/daily-plan";
import { GoalActivityLine } from "../GoalActivityLine";

/** The week's goals, each one tap from being one of today's. */
export function ProjectList({
	projects,
	activity,
	todayTitles,
	full,
	onPick,
}: {
	projects: PlanItem[];
	activity: Record<string, SessionLine[]>;
	/** Today's goals, lowercased, to mark what is picked already. */
	todayTitles: Set<string>;
	/** Today already has its few goals. */
	full: boolean;
	onPick: (project: PlanItem) => void;
}) {
	return (
		<View className="gap-2">
			{projects.map((project) => {
				const picked = todayTitles.has(project.title.trim().toLowerCase());
				const done = project.status === "done";
				return (
					<View
						key={project.id}
						className="bg-card border-border flex-row items-center gap-3 rounded-xl border px-3 py-3"
					>
						<View className="flex-1">
							<Text
								className={done ? "text-muted-foreground line-through" : ""}
							>
								{project.title}
							</Text>
							<GoalActivityLine sessions={activity[project.id]} />
						</View>
						{done ? null : picked ? (
							<Text className="text-muted-foreground text-xs">已在今天</Text>
						) : (
							<Pressable
								disabled={full}
								onPress={() => onPick(project)}
								hitSlop={8}
								className="border-primary rounded-lg border px-2.5 py-1"
								style={{ opacity: full ? 0.4 : 1 }}
							>
								<Text className="text-primary text-xs font-medium">＋今天</Text>
							</Pressable>
						)}
					</View>
				);
			})}
		</View>
	);
}
