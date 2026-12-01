export const ALLOWED_QUOTA_SOURCES = [
	"maso",
	"claude_code",
	"claude",
	"codex",
	"llmbox",
	"traex",
	"trae_cn",
	"workbuddy",
	"doubaowork",
] as const;

export type AllowedQuotaSource = (typeof ALLOWED_QUOTA_SOURCES)[number];
