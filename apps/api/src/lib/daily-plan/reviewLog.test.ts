import { describe, expect, it } from "bun:test";
import { formatReview, withDayReview } from "./reviewLog";

const log = `# 2026-12

## 2026-12-03 周四

**做了什么**
- 建了计划
`;

describe("withDayReview", () => {
	it("adds the day on top, then replaces only its own review", () => {
		const added = withDayReview(
			log,
			"2026-12-12",
			"**做了什么**\n- 推进：难度标签",
		);
		expect(added).toBe(`# 2026-12

## 2026-12-12 周六

<!-- 计划与复盘 -->
**做了什么**
- 推进：难度标签
<!-- /计划与复盘 -->

## 2026-12-03 周四

**做了什么**
- 建了计划
`);
		const kept = added.replace(
			"## 2026-12-12 周六\n",
			"## 2026-12-12 周六\n\n- 自己写的一句\n",
		);
		const replaced = withDayReview(
			kept,
			"2026-12-12",
			"**学到了**\n- 先挑三个",
		);
		expect(replaced).toContain(
			"- 自己写的一句\n\n<!-- 计划与复盘 -->\n**学到了**\n- 先挑三个\n<!-- /计划与复盘 -->\n\n## 2026-12-03",
		);
		expect(replaced).not.toContain("推进：难度标签");
		expect(withDayReview(null, "2026-12-01", "x")).toBe(
			"# 2026-12\n\n## 2026-12-01 周二\n\n<!-- 计划与复盘 -->\nx\n<!-- /计划与复盘 -->\n",
		);
	});
});

describe("formatReview", () => {
	it("writes the log's sections and leaves empty ones out", () => {
		expect(
			formatReview({
				done: ["- 推进：难度标签", " "],
				learned: "",
				next: "先挑三个",
			}),
		).toBe("**做了什么**\n- 推进：难度标签\n\n**下次改进**\n- 先挑三个");
	});
});
