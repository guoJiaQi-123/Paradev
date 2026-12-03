import { createFileRoute } from "@tanstack/react-router";
import { DailyPlanPage } from "renderer/components/DailyPlan/DailyPlanPage";

export const Route = createFileRoute("/_authenticated/_dashboard/plan/")({
	component: PlanRoutePage,
});

function PlanRoutePage() {
	return <DailyPlanPage />;
}
