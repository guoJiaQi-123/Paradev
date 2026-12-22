import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { Button } from "@superset/ui/button";
import { LuLoaderCircle } from "react-icons/lu";

/** Stands in for a report that was opened from a link and is not in the list. */
export function LinkedDocStatus({
	status,
	onOpenInBrowser,
}: {
	status: "searching" | "offline" | "missing";
	onOpenInBrowser: () => void;
}) {
	if (status === "searching") {
		return (
			<>
				<SpinningIcon
					icon={LuLoaderCircle}
					className="size-5 animate-spin opacity-60"
				/>
				<p>正在找这份报告…</p>
			</>
		);
	}
	return (
		<>
			<p>
				{status === "offline"
					? "项目文档台没连上，处理好左侧的提示后会自动打开这份报告"
					: "文档台里没有这份报告，可能已经删除，或者你没有权限"}
			</p>
			<Button
				type="button"
				size="sm"
				variant="outline"
				onClick={onOpenInBrowser}
			>
				在浏览器打开
			</Button>
		</>
	);
}
