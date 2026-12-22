import { Trans } from "@lingui/react/macro";
import { WaveSpinner } from "@superset/ui/atoms/WaveSpinner";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuTrigger,
} from "@superset/ui/context-menu";
import { cn } from "@superset/ui/utils";
import { LuPin, LuPinOff } from "react-icons/lu";
import { RailButton } from "renderer/routes/_authenticated/_dashboard/components/RailButton";
import type { RailDestination } from "../../hooks/useRailDestinations";
import { useRailPinsStore } from "../../stores/railPinsStore";
import { RailAlertDot } from "../RailAlertDot";

interface PinnableRailButtonProps {
	destination: RailDestination;
}

export function PinnableRailButton({ destination }: PinnableRailButtonProps) {
	const setPinned = useRailPinsStore((state) => state.setPinned);

	return (
		<ContextMenu>
			<ContextMenuTrigger asChild>
				<div>
					<RailButton
						label={
							destination.alertLabel ??
							destination.busyLabel ??
							destination.label
						}
						icon={destination.icon}
						isIconFilled={destination.isIconFilled}
						isActive={destination.isActive}
						onClick={destination.onClick}
						badge={
							destination.alertLabel ? (
								<RailAlertDot
									className={cn(
										"absolute top-2 right-2",
										destination.alertClassName,
									)}
								/>
							) : destination.busyLabel ? (
								<WaveSpinner
									size="compact"
									className="absolute top-1.5 right-1.5 text-highlight"
								/>
							) : undefined
						}
					/>
				</div>
			</ContextMenuTrigger>
			<ContextMenuContent>
				<ContextMenuItem
					onSelect={() => setPinned(destination.id, !destination.isPinned)}
				>
					{destination.isPinned ? (
						<>
							<LuPinOff className="size-4" />
							<Trans>Unpin</Trans>
						</>
					) : (
						<>
							<LuPin className="size-4" />
							<Trans>Pin</Trans>
						</>
					)}
				</ContextMenuItem>
			</ContextMenuContent>
		</ContextMenu>
	);
}
