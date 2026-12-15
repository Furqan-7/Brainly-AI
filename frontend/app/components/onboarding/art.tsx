import { AiAppLogo } from "@/app/components/brand/aiApps";
import { BrainBubble } from "@/app/components/brand/BrainBubble";

/**
 * Drawings for the welcome screens: ink lines with one rust accent (Brainly's dot), on a plain
 * paper tile. Each shows the actual gesture (the share sheet, the toolbar button, the pasted link)
 * rather than a generic icon.
 */

const INK = "var(--color-on-surface)";
const SOFT = "#bdb4ad";
const RUST = "var(--color-primary)";
const TILE = "var(--color-surface-container)";
const line = { fill: "none", stroke: INK, strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** A phone whose share sheet has Brainly picked. */
export function ShareArt({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
            <rect x={13} y={3.5} width={22} height={41} rx={5} {...line} />
            <path d="M24 19V9.5M20 13l4-4 4 4" {...line} />
            <path d="M13.9 26.5h20.2" stroke={SOFT} strokeWidth={1.4} />
            <circle cx={18.5} cy={33} r={2.6} fill={SOFT} />
            <circle cx={24} cy={33} r={2.6} fill={SOFT} />
            <rect x={26.8} y={29.8} width={7} height={6.4} rx={2} fill={INK} />
            <circle cx={33.4} cy={30.2} r={1.7} fill={RUST} stroke={TILE} strokeWidth={0.9} />
            <path d="M17 39.5h14" stroke={SOFT} strokeWidth={1.4} strokeLinecap="round" />
        </svg>
    );
}

/** A browser window with the Brainly button in its toolbar, and the pointer on it. */
export function ExtensionArt({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
            <rect x={4} y={8} width={40} height={32} rx={5} {...line} />
            <path d="M4.9 16h38.2" {...line} />
            <circle cx={9.5} cy={12} r={1.2} fill={INK} />
            <circle cx={13.5} cy={12} r={1.2} fill={INK} />
            <circle cx={17.5} cy={12} r={1.2} fill={INK} />
            <rect x={33.2} y={9.6} width={6.4} height={5} rx={1.6} fill={INK} />
            <circle cx={39.2} cy={9.9} r={1.6} fill={RUST} stroke={TILE} strokeWidth={0.8} />
            <path d="M10 23h18M10 28h14M10 33h10" stroke={SOFT} strokeWidth={1.6} strokeLinecap="round" />
            <path d="M34 20.5l7.2 3-3 1.1-1.2 3z" fill={INK} stroke={INK} strokeWidth={1} strokeLinejoin="round" />
        </svg>
    );
}

/** A link pasted into the add box, with the cursor after it. */
export function PasteArt({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
            <rect x={3} y={14} width={42} height={20} rx={10} {...line} />
            <path
                d="M13.4 25.6l-1.5 1.5a2.9 2.9 0 0 1-4.1-4.1l1.9-1.9a2.9 2.9 0 0 1 4.1 0M12 22.4l1.5-1.5a2.9 2.9 0 0 1 4.1 4.1l-1.9 1.9a2.9 2.9 0 0 1-4.1 0"
                {...line}
                strokeWidth={1.6}
            />
            <path d="M21.5 24h10" stroke={SOFT} strokeWidth={2} strokeLinecap="round" />
            <path d="M35.5 19v10" stroke={RUST} strokeWidth={2} strokeLinecap="round" />
        </svg>
    );
}

/** The Claude and ChatGPT marks, overlapping. */
export function AiPairArt({ large = false }: { large?: boolean }) {
    const disc = `absolute grid place-items-center rounded-full border border-outline-variant/70 bg-surface-container-lowest ${large ? "size-[38px]" : "size-[27px]"}`;
    return (
        <span className="relative block size-full" aria-hidden="true">
            <span className={`${disc} ${large ? "top-2.5 left-2.5" : "top-1.5 left-1.5"}`}>
                <AiAppLogo app="claude" className={large ? "size-[22px]" : "size-[15px]"} />
            </span>
            <span className={`${disc} ${large ? "right-2.5 bottom-2.5" : "right-1.5 bottom-1.5"}`}>
                <AiAppLogo app="chatgpt" className={large ? "size-[21px]" : "size-[14px]"} />
            </span>
        </span>
    );
}

export type WayArt = "share" | "extension" | "paste" | "ai";

/** The paper tile the drawings sit on. */
export function ArtTile({ art, large = false }: { art: WayArt; large?: boolean }) {
    const svg = large ? "size-[60px]" : "size-[44px]";
    return (
        <span className={`grid flex-none place-items-center border border-outline-variant/60 bg-surface-container ${large ? "size-[84px] rounded-[22px]" : "size-14 rounded-2xl"}`}>
            {art === "share" && <ShareArt className={svg} />}
            {art === "extension" && <ExtensionArt className={svg} />}
            {art === "paste" && <PasteArt className={svg} />}
            {art === "ai" && <AiPairArt large={large} />}
        </span>
    );
}

/** Small line glyphs for the saved cards. */
const glyph = { width: 13, height: 13, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** Three saves (a reel, a thread, a PDF) fanned out above the Brainly bubble. */
export function SavesArt({ className }: { className?: string }) {
    const card = "absolute w-[124px] grid gap-[7px] rounded-2xl border border-outline-variant/70 bg-surface-container-lowest p-2 shadow-[0_18px_30px_-18px_rgba(60,35,20,0.45)]";
    const ln = "h-1.5 rounded-full bg-surface-container-highest/70";
    const lbl = "flex items-center gap-[5px] text-[11px] font-semibold text-on-surface-variant";
    return (
        <div className={`relative h-[270px] w-[290px] ${className ?? ""}`} aria-hidden="true">
            <div className={`${card} top-[22px] left-2 -rotate-[11deg] motion-safe:animate-[saves-in_0.6s_0.05s_both]`}>
                <div className="grid h-[86px] place-items-center rounded-[10px] bg-gradient-to-br from-[#3a2c25] to-[#141414]">
                    <span className="grid size-[30px] place-items-center rounded-full bg-white/15 text-white">
                        <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor"><path d="M8 5.5v13l10-6.5z" /></svg>
                    </span>
                </div>
                <span className={lbl}>
                    <svg {...glyph}><rect x={3} y={3} width={18} height={18} rx={5} /><path d="M10 8.5v7l6-3.5z" fill="currentColor" stroke="none" /></svg>
                    Reel · 0:42
                </span>
            </div>
            <div className={`${card} top-0 left-[83px] z-[2] motion-safe:animate-[saves-in_0.6s_0.15s_both]`}>
                <div className="grid h-[86px] content-center justify-items-start gap-1.5 rounded-[10px] bg-surface-container px-3">
                    <span className="flex items-center gap-1.5">
                        <span className="size-4 rounded-full bg-on-surface" />
                        <span className={`${ln} w-11`} />
                    </span>
                    <span className={`${ln} w-[84px] bg-surface-container-highest`} />
                    <span className={`${ln} w-[70px] bg-surface-container-highest`} />
                    <span className={`${ln} w-[52px] bg-surface-container-highest`} />
                </div>
                <span className={lbl}>
                    <svg {...glyph}><path d="M4 5h16M4 10h16M4 15h10" /></svg>
                    Thread
                </span>
            </div>
            <div className={`${card} top-[22px] left-[158px] rotate-[11deg] motion-safe:animate-[saves-in_0.6s_0.25s_both]`}>
                <div className="grid h-[86px] content-center justify-items-start gap-1.5 rounded-[10px] border border-outline-variant/60 px-3">
                    <span className="text-[10px] font-bold tracking-[0.06em] text-primary">PDF</span>
                    <span className={`${ln} w-[84px]`} />
                    <span className={`${ln} w-[74px]`} />
                    <span className={`${ln} w-[60px]`} />
                </div>
                <span className={lbl}>
                    <svg {...glyph}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>
                    Research
                </span>
            </div>
            <div className="absolute bottom-0 left-1/2 grid size-[92px] -translate-x-1/2 motion-safe:animate-[bubble-in_0.5s_0.45s_both] place-items-center rounded-[28px] border border-outline-variant/70 bg-surface-container-lowest shadow-[0_24px_40px_-20px_rgba(60,35,20,0.55)]">
                <BrainBubble className="size-[54px] text-on-surface" />
            </div>
        </div>
    );
}
