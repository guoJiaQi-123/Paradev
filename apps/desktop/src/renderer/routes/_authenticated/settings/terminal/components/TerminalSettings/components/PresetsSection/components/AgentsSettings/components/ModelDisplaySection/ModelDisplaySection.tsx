import { ModelDisplayList } from "renderer/routes/_authenticated/components/ModelDisplayList";
import { Section } from "../AgentFormControls";

export function ModelDisplaySection({ presetId }: { presetId: string }) {
	return (
		<Section title="模型显示">
			<p className="text-sm text-muted-foreground">
				关掉的模型不会出现在电脑和手机的模型选择里（正在用的除外）；别名会替换显示的名字。设置存在
				devbox 上，手机会自动同步。
			</p>
			<ModelDisplayList presetId={presetId} />
		</Section>
	);
}
