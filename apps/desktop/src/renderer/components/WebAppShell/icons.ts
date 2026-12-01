import type { ComponentType } from "react";
import {
	TbBook,
	TbCpu,
	TbDatabase,
	TbFeather,
	TbHistory,
	TbLayoutGrid,
	TbTerminal2,
	TbWorld,
} from "react-icons/tb";
import type { WebAppIconKey } from "renderer/stores/web-apps";

export type WebAppIconComponent = ComponentType<{
	className?: string;
	strokeWidth?: number;
}>;

export const WEB_APP_ICON_MAP: Record<WebAppIconKey, WebAppIconComponent> = {
	globe: TbWorld,
	bird: TbFeather,
	history: TbHistory,
	terminal: TbTerminal2,
	database: TbDatabase,
	book: TbBook,
	layout: TbLayoutGrid,
	cpu: TbCpu,
};

export const WEB_APP_ICON_OPTIONS: ReadonlyArray<{
	key: WebAppIconKey;
	label: string;
	icon: WebAppIconComponent;
}> = [
	{ key: "globe", label: "网页", icon: TbWorld },
	{ key: "bird", label: "Magpie", icon: TbFeather },
	{ key: "history", label: "历史", icon: TbHistory },
	{ key: "terminal", label: "终端", icon: TbTerminal2 },
	{ key: "database", label: "数据", icon: TbDatabase },
	{ key: "book", label: "文档", icon: TbBook },
	{ key: "layout", label: "看板", icon: TbLayoutGrid },
	{ key: "cpu", label: "算力", icon: TbCpu },
];
