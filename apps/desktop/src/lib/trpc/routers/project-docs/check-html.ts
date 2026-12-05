/**
 * Port of `check_html` from the project-html-docs skill (project_docs_cli.py):
 * the machine-checkable rules of its HTML report standard, run before upload.
 * Errors should be fixed; warnings need a human look. Keep the rules in sync with the skill.
 */
export interface HtmlCheck {
	passed: boolean;
	errors: number;
	warnings: number;
	issues: { level: "error" | "warn"; rule: string; message: string }[];
}

const TEMPLATE_TITLE = "HTML 报告规范 v1.1 · 怎样写一份完美的报告 · 2026-11-11";
const TEMPLATE_H1 = "怎样写一份完美的HTML报告";

export function checkHtml(html: string): HtmlCheck {
	const issues: HtmlCheck["issues"] = [];
	const add = (level: "error" | "warn", rule: string, message: string) =>
		issues.push({ level, rule, message });

	const lower = html.toLowerCase();
	const body = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
	const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)]
		.map((m) => m[1])
		.join(" ");

	const external = [
		...html.matchAll(
			/<(?:script|link|img|iframe|source|video|audio|embed)\b[^>]*?\s(?:src|href)\s*=\s*["']?((?:https?:)?\/\/[^"'\s>]+)/gi,
		),
	].map((m) => m[1]);
	if (external.length) {
		add(
			"error",
			"zero-deps",
			`引用了 ${external.length} 个外部资源（CDN/字体/外链图片），需内联：${external.slice(0, 3).join(", ")}`,
		);
	}
	if (/@import\s+url\(\s*["']?(?:https?:)?\/\//i.test(html)) {
		add("error", "zero-deps", "CSS @import 了外部样式，需内联");
	}
	const relative = [
		...html.matchAll(
			/<(?:img|script|link|source|video|audio)\b[^>]*?\s(?:src|href)\s*=\s*["']([^"']+)/gi,
		),
	]
		.map((m) => m[1] ?? "")
		.filter((u) => !/^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(u));
	if (relative.length) {
		add(
			"error",
			"zero-deps",
			`相对路径资源在 srcdoc 里会按宿主地址解析而 404，改为 data URI 或内联：${relative.slice(0, 3).join(", ")}`,
		);
	}

	const h1 = body.match(/<h1[\s>]/gi)?.length ?? 0;
	if (h1 !== 1) {
		add(
			"error",
			"headings",
			`全页应只有 1 个 h1，当前 ${h1} 个（宿主按 h1–h3 生成目录）`,
		);
	}
	if (!/<h2[\s>]/i.test(body)) {
		add("warn", "headings", "没有 h2 章节标题，宿主目录会是空的");
	}
	const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim();
	if (!title) add("error", "meta", "缺少 <title>");
	else if (title === TEMPLATE_TITLE) {
		add(
			"error",
			"template-identity",
			"仍沿用模板的 <title>，请替换为本报告的主题与日期",
		);
	}
	const h1Text = body.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
	if (
		h1Text !== undefined &&
		h1Text.replace(/<[^>]+>|\s+/g, "") === TEMPLATE_H1
	) {
		add(
			"error",
			"template-identity",
			"首屏 <h1> 仍是模板示例；<main> 外的 .hero 也必须替换",
		);
	}
	if (!lower.includes('name="viewport"') && !lower.includes("name=viewport")) {
		add("error", "meta", '缺少 <meta name="viewport">，手机上会被缩小显示');
	}
	if (!/<html[^>]*\slang=/i.test(html)) {
		add("warn", "meta", '<html> 缺少 lang 属性（中文报告用 lang="zh-CN"）');
	}

	if (
		/\b(?:localStorage|sessionStorage)\b|document\.cookie/.test(scripts) &&
		!scripts.includes("catch")
	) {
		add(
			"error",
			"sandbox",
			"访问了 localStorage/sessionStorage/Cookie 但没有 try/catch，沙箱里会抛 SecurityError 中断脚本",
		);
	}
	if (
		/<a\b[^>]*href\s*=\s*["']#[^"']/i.test(body) &&
		!scripts.includes("scrollIntoView")
	) {
		add(
			"error",
			"sandbox",
			'有 href="#…" 页内锚点但没有脚本拦截；srcdoc 里点击会把框架导航到宿主页面',
		);
	}
	if (
		(/target\s*=\s*["']?_blank/i.test(body) ||
			scripts.includes("window.open")) &&
		!scripts.includes("copyText") &&
		!scripts.includes("clipboard")
	) {
		add(
			"warn",
			"sandbox",
			"使用了新窗口外链，沙箱没有 allow-popups，需在被拦截时提供复制网址等降级",
		);
	}
	if (
		scripts.includes("navigator.clipboard") &&
		!scripts.includes("execCommand")
	) {
		add(
			"warn",
			"sandbox",
			"只用了 Clipboard API，沙箱里可能被拒，需要降级方案",
		);
	}

	if (
		!lower.includes("prefers-reduced-motion") &&
		(lower.includes("@keyframes") || lower.includes("transition"))
	) {
		add("error", "motion", "有动效但没有 prefers-reduced-motion 适配");
	}
	if (/animation[^;{}]*\binfinite\b/i.test(html)) {
		add("warn", "motion", "存在无限循环动画，确认它不是装饰性的");
	}
	if (
		!/\.js\b[^{]*\.reveal|reveal[^{]*\{[^}]*opacity\s*:\s*0/.test(html) &&
		/opacity\s*:\s*0/.test(html) &&
		lower.includes("<script")
	) {
		add(
			"warn",
			"motion",
			"有初始 opacity:0 的元素，确认关掉脚本（缩略图、打印）时内容仍可见",
		);
	}
	if (
		!lower.includes("prefers-color-scheme") &&
		!lower.includes("data-theme")
	) {
		add("warn", "visual", "没有深色模式适配");
	}
	if (!lower.includes("@media print")) {
		add("warn", "print", "没有 @media print 打印样式");
	}

	const size = Buffer.byteLength(html, "utf8");
	const mib = (size / 1048576).toFixed(1);
	if (size > 5 * 1024 * 1024) {
		add(
			"error",
			"size",
			`文件 ${mib} MiB，超过 5 MiB，预览会很慢；压缩图片或拆分`,
		);
	} else if (size > 2 * 1024 * 1024) {
		add("warn", "size", `文件 ${mib} MiB，建议压缩内联图片`);
	}

	const errors = issues.filter((i) => i.level === "error").length;
	return {
		passed: errors === 0,
		errors,
		warnings: issues.length - errors,
		issues,
	};
}
