import { cn } from "@superset/ui/utils";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";

interface SloganEntry {
	text: string;
	sub?: string;
}

const SLOGAN_POOL: readonly SloganEntry[] = [
	{ text: "今天造点什么？", sub: "Always on · Ready to build" },
	{ text: "把想法跑起来。", sub: "Less talk, more shipping" },
	{ text: "少写样板，多做决定。", sub: "Focus on what matters" },
	{ text: "随时在线，随时开干。", sub: "24/7 Devbox Brain" },
	{ text: "保持推进，保持简单。", sub: "Keep it simple, ship it fast" },
	{ text: "交给 Agent，继续往前。", sub: "Delegate the toil" },
	{ text: "先把能跑的做出来。", sub: "Make it work, then make it right" },
	{ text: "一次只解决一个真问题。", sub: "Root cause over symptoms" },
	{ text: "Build something useful.", sub: "从一个小提交开始" },
	{ text: "Ship fast, stay curious.", sub: "每个工作区都是一次实验" },
	{ text: "想法落地，从这里开始。", sub: "From spark to commit" },
	{ text: "最好的代码，是刚好够用的代码。", sub: "Minimal & crisp" },
];

const LAST_INDEX_KEY = "superset-new-workspace-slogan-idx";

function getTimeGreeting(): string {
	const hour = new Date().getHours();
	if (hour < 6) return "夜深了";
	if (hour < 12) return "早安";
	if (hour < 18) return "下午好";
	return "晚上好";
}

function pickNextIndex(excludeIndex?: number): number {
	const len = SLOGAN_POOL.length;
	if (len <= 1) return 0;

	let prev = excludeIndex;
	if (prev === undefined) {
		try {
			const stored = window.sessionStorage.getItem(LAST_INDEX_KEY);
			if (stored !== null) {
				const parsed = Number.parseInt(stored, 10);
				if (Number.isFinite(parsed) && parsed >= 0 && parsed < len) {
					prev = parsed;
				}
			}
		} catch {
			// ignore storage errors
		}
	}

	// Deterministic daily seed offset + random step so every open feels fresh
	const daySeed = Math.floor(Date.now() / 86_400_000);
	let next = (daySeed + Math.floor(Math.random() * len)) % len;
	if (prev !== undefined && next === prev) {
		next = (next + 1) % len;
	}
	try {
		window.sessionStorage.setItem(LAST_INDEX_KEY, String(next));
	} catch {
		// ignore storage errors
	}
	return next;
}

interface NewWorkspaceSloganProps {
	isOpen?: boolean;
	className?: string;
}

export function NewWorkspaceSlogan({
	isOpen = true,
	className,
}: NewWorkspaceSloganProps) {
	const prefersReducedMotion = useReducedMotion();
	const [index, setIndex] = useState<number>(() => pickNextIndex());
	const [greeting, setGreeting] = useState<string>(() => getTimeGreeting());

	// Pick a fresh slogan every time the screen opens
	useEffect(() => {
		if (!isOpen) return;
		setGreeting(getTimeGreeting());
		setIndex((prev) => pickNextIndex(prev));
	}, [isOpen]);

	const handleCycle = useCallback(() => {
		setGreeting(getTimeGreeting());
		setIndex((prev) => {
			const next = (prev + 1) % SLOGAN_POOL.length;
			try {
				window.sessionStorage.setItem(LAST_INDEX_KEY, String(next));
			} catch {
				// ignore storage errors
			}
			return next;
		});
	}, []);

	const current = SLOGAN_POOL[index] ?? SLOGAN_POOL[0];

	return (
		<button
			type="button"
			onClick={handleCycle}
			title="点击换一句"
			className={cn(
				"group relative flex flex-col items-center gap-1.5 rounded-xl px-4 py-2 text-center select-none transition-colors hover:bg-fill-hover/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
				className,
			)}
		>
			<div className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground/80">
				<span className="relative flex size-1.5">
					{!prefersReducedMotion && (
						<span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/75 opacity-60" />
					)}
					<span className="relative inline-flex size-1.5 rounded-full bg-emerald-500" />
				</span>
				<span>{greeting}</span>
				{current.sub && (
					<>
						<span className="text-muted-foreground/40">·</span>
						<span className="font-mono text-[10.5px] text-muted-foreground/70">
							{current.sub}
						</span>
					</>
				)}
			</div>

			<div className="relative flex h-9 items-center justify-center overflow-hidden">
				<AnimatePresence mode="wait" initial={false}>
					<motion.span
						key={index}
						initial={
							prefersReducedMotion
								? { opacity: 0 }
								: { opacity: 0, y: 10, filter: "blur(6px)" }
						}
						animate={
							prefersReducedMotion
								? { opacity: 1 }
								: { opacity: 1, y: 0, filter: "blur(0px)" }
						}
						exit={
							prefersReducedMotion
								? { opacity: 0 }
								: { opacity: 0, y: -10, filter: "blur(6px)" }
						}
						transition={{
							duration: prefersReducedMotion ? 0.15 : 0.34,
							ease: [0.22, 1, 0.36, 1],
						}}
						className="bg-gradient-to-b from-foreground to-foreground/70 bg-clip-text text-[22px] font-medium tracking-tight text-transparent"
					>
						{current.text}
					</motion.span>
				</AnimatePresence>
			</div>
		</button>
	);
}
