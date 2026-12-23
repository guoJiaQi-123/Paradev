import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@superset/ui/dialog";
import { ModelDisplayList } from "renderer/routes/_authenticated/components/ModelDisplayList";

/** The model display settings of one agent, over the chat they apply to. */
export function ModelDisplayDialog({
	presetId,
	agentLabel,
	onClose,
}: {
	presetId: string;
	agentLabel?: string;
	onClose: () => void;
}) {
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent
				onOpenAutoFocus={(event) => event.preventDefault()}
				className="flex max-h-[min(720px,85vh)] flex-col sm:max-w-2xl"
			>
				<DialogHeader>
					<DialogTitle>
						{agentLabel ? `${agentLabel} 模型显示` : "模型显示"}
					</DialogTitle>
					<DialogDescription>
						关掉的不再出现在电脑和手机的选择器里，正在用的除外。别名会替换显示的名字。
					</DialogDescription>
				</DialogHeader>
				<ModelDisplayList presetId={presetId} />
			</DialogContent>
		</Dialog>
	);
}
