import { Text } from "@/components/ui/text";

const LABEL: Record<string, string> = {
	idle: "未开始",
	running: "讨论中",
	paused: "已暂停",
	summarizing: "正在总结",
};

export function StatusPill({ status }: { status: string }) {
	const live = status === "running" || status === "summarizing";
	return (
		<Text
			className={
				live
					? "bg-primary/15 text-primary rounded px-1.5 py-0.5 text-[11px]"
					: "bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[11px]"
			}
		>
			{LABEL[status] ?? status}
		</Text>
	);
}
