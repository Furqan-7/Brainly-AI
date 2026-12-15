"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Check } from "lucide-react";
import { setStage, TOUR_ENDED } from "./store";

/**
 * The guided tour: the screen dims and a spotlight points at one thing at a time, with a short
 * card next to it. It runs on the Library. Each stop finds its target by `data-tour="…"`; on
 * phones, stops in the menu open the menu first.
 */

type Stop = { target: string; title: string; body: (isPro: boolean) => string; inMenu?: boolean };

const STOPS: Stop[] = [
    { target: "add", title: "Save anything here", body: () => "Paste a link, upload a PDF or write a note. Brainly fills in the title, summary and tags." },
    { target: "search", title: "Find it by meaning", body: () => "Type what you remember, like “that pasta reel”. Brainly finds it even when the words don't match." },
    { target: "ask", title: "Ask your brain", body: () => "Ask a question and get an answer from your saves, with links to where it came from.", inMenu: true },
    { target: "collections", title: "Group saves into collections", body: () => "Make collections like Recipes or Design, then add to them from the Library or right when you save.", inMenu: true },
    {
        target: "connect",
        title: "Use it in Claude and ChatGPT",
        body: (pro) => `Connect once, then ask about your saves from those apps.${pro ? "" : " Part of Pro."}`,
        inMenu: true,
    },
];

type Box = { x: number; y: number; w: number; h: number };
type View = { box: Box | null; vw: number; vh: number; tipH: number };

const PAD = 6;
const GAP = 16;
const EDGE = 12;
const PHONE = "(max-width: 767px)";

/** The visible element a stop points at (the sidebar, the phone bar and the menu each have their own). */
function findTarget(key: string): HTMLElement | null {
    for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${key}"]`)) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth) return el;
    }
    return null;
}

export function Tour({ userId, isPro, setMenuOpen }: { userId: number; isPro: boolean; setMenuOpen: (open: boolean) => void }) {
    const [i, setI] = useState(0);
    const [view, setView] = useState<View>({ box: null, vw: 0, vh: 0, tipH: 160 });
    const root = useRef<HTMLDivElement>(null);
    const tip = useRef<HTMLDivElement>(null);
    const router = useRouter();
    const pathname = usePathname();
    const stop = STOPS[i];
    const last = i === STOPS.length - 1;

    // The tour shows the Library (stop 2 points at its search)
    useEffect(() => {
        if (pathname !== "/library") router.push("/library");
    }, [pathname, router]);

    const go = (n: number) => {
        setI(n);
        if (window.matchMedia(PHONE).matches) setMenuOpen(!!STOPS[n].inMenu);
    };
    const end = (how: "done" | "skipped") => {
        setMenuOpen(false);
        setStage(userId, "done");
        window.dispatchEvent(new CustomEvent(TOUR_ENDED, { detail: how }));
    };
    const next = () => (last ? end("done") : go(i + 1));
    const back = () => (i > 0 ? go(i - 1) : end("skipped"));

    // Follow the target every frame: it can move (menu sliding in, page settling, scrolling, resizing)
    useEffect(() => {
        let frame = 0;
        let scrolled = false;
        const started = performance.now();
        const tick = () => {
            const el = findTarget(stop.target);
            const host = root.current;
            if (host) {
                const hr = host.getBoundingClientRect();
                // The app is zoomed out on large screens; work in the overlay's own units
                const z = hr.width / (host.offsetWidth || 1) || 1;
                let box: Box | null = null;
                if (el) {
                    if (!scrolled) {
                        el.scrollIntoView({ block: "nearest" });
                        scrolled = true;
                    }
                    const r = el.getBoundingClientRect();
                    box = { x: (r.left - hr.left) / z, y: (r.top - hr.top) / z, w: r.width / z, h: r.height / z };
                } else if (performance.now() - started < 3000) {
                    frame = requestAnimationFrame(tick);
                    return; // give the page a moment to show it
                }
                const next: View = { box, vw: host.offsetWidth, vh: host.offsetHeight, tipH: tip.current?.offsetHeight ?? 160 };
                setView((prev) => (same(prev, next) ? prev : next));
            }
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [stop.target]);

    // Keys: → or Enter for next, ← for back, Esc to leave
    const keys = useRef({ next, back, end });
    useEffect(() => {
        keys.current = { next, back, end };
    });
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") keys.current.end("skipped");
            else if (e.key === "ArrowRight" || e.key === "Enter") keys.current.next();
            else if (e.key === "ArrowLeft") keys.current.back();
            else return;
            e.preventDefault();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const place = placeTip(view);

    return (
        <div ref={root} className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Guided tour">
            {/* The spotlight: a hole in the dimmed screen around the target */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute rounded-[14px] transition-all duration-300 ease-out"
                style={
                    view.box
                        ? {
                              left: view.box.x - PAD,
                              top: view.box.y - PAD,
                              width: view.box.w + PAD * 2,
                              height: view.box.h + PAD * 2,
                              boxShadow: "0 0 0 9999px rgba(24,20,18,0.58), 0 0 0 3px var(--color-surface-container-lowest)",
                          }
                        : { inset: 0, background: "rgba(24,20,18,0.58)" }
                }
            />

            <AnimatePresence mode="wait">
                <motion.div
                    key={i}
                    ref={tip}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="absolute grid w-[320px] max-w-[calc(100%-24px)] gap-[7px] rounded-[18px] bg-lp-paper px-4 pt-4 pb-3.5 shadow-[0_24px_44px_-16px_rgba(0,0,0,0.55)]"
                    style={{ left: place.left, top: place.top }}
                    aria-live="polite"
                >
                    {/* The little arrow towards the target */}
                    {place.caret && (
                        <span
                            aria-hidden="true"
                            className="absolute size-3.5 rotate-45 rounded-[3px] bg-lp-paper"
                            style={
                                place.caret.side === "right"
                                    ? { left: -6, top: place.caret.at }
                                    : place.caret.side === "below"
                                      ? { top: -6, left: place.caret.at }
                                      : { bottom: -6, left: place.caret.at }
                            }
                        />
                    )}
                    <span className="text-[11.5px] font-bold tracking-[0.1em] text-on-surface-variant uppercase">
                        {i + 1} of {STOPS.length}
                    </span>
                    <h3 className="font-headline text-[20px] leading-tight font-normal">{stop.title}</h3>
                    <p className="text-[13.5px] leading-normal text-on-surface-variant">{stop.body(isPro)}</p>
                    <div className="mt-1.5 flex items-center justify-between">
                        <span className="flex items-center gap-[5px]">
                            {STOPS.map((_, j) => (
                                <span key={j} className={`h-1.5 rounded-full ${j === i ? "w-4 bg-on-surface" : "w-1.5 bg-outline-variant"}`} />
                            ))}
                        </span>
                        <span className="flex items-center gap-2.5">
                            <button type="button" onClick={back} className="px-1 py-1 text-[13px] text-on-surface-variant transition-colors hover:text-on-surface">
                                {i === 0 ? "Skip tour" : "Back"}
                            </button>
                            <button type="button" onClick={next} autoFocus className="h-8 rounded-[10px] bg-primary-container px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-black">
                                {last ? "Done" : "Next"}
                            </button>
                        </span>
                    </div>
                </motion.div>
            </AnimatePresence>
        </div>
    );
}

function same(a: View, b: View) {
    const r = (n: number) => Math.round(n * 2) / 2;
    if (a.vw !== b.vw || a.vh !== b.vh || r(a.tipH) !== r(b.tipH)) return false;
    if (!a.box || !b.box) return a.box === b.box;
    return r(a.box.x) === r(b.box.x) && r(a.box.y) === r(b.box.y) && r(a.box.w) === r(b.box.w) && r(a.box.h) === r(b.box.h);
}

type Place = { left: number; top: number; caret: { side: "right" | "below" | "above"; at: number } | null };

/** Right of a sidebar item when there's room, otherwise below the target, otherwise above it. */
function placeTip({ box, vw, vh, tipH }: View): Place {
    const w = Math.min(320, vw - 24);
    if (!box) return { left: (vw - w) / 2, top: Math.max(EDGE, (vh - tipH) / 2), caret: null };
    const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;

    if (box.w < vw / 3 && box.x + box.w + PAD + GAP + w <= vw - EDGE) {
        const top = clamp(cy - 34, EDGE, vh - tipH - EDGE);
        return { left: box.x + box.w + PAD + GAP, top, caret: { side: "right", at: clamp(cy - top - 7, 14, tipH - 28) } };
    }
    const left = clamp(cx - w / 2, EDGE, vw - w - EDGE);
    const at = clamp(cx - left - 7, 16, w - 30);
    if (box.y + box.h + PAD + GAP + tipH <= vh - EDGE) return { left, top: box.y + box.h + PAD + GAP, caret: { side: "below", at } };
    return { left, top: Math.max(EDGE, box.y - PAD - GAP - tipH), caret: { side: "above", at } };
}

/** A short note after the tour, saying where to replay it. */
export function TourEndedToast() {
    const [shown, setShown] = useState<"done" | "skipped" | null>(null);
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        const onEnd = (e: Event) => {
            setShown((e as CustomEvent<"done" | "skipped">).detail);
            clearTimeout(timer);
            timer = setTimeout(() => setShown(null), 5000);
        };
        window.addEventListener(TOUR_ENDED, onEnd);
        return () => {
            window.removeEventListener(TOUR_ENDED, onEnd);
            clearTimeout(timer);
        };
    }, []);
    return (
        <AnimatePresence>
            {shown && (
                <motion.div
                    role="status"
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 16 }}
                    className="fixed right-4 bottom-4 left-4 z-[70] flex gap-3 rounded-[18px] bg-primary-container p-4 text-white shadow-[0_24px_44px_-16px_rgba(0,0,0,0.55)] md:left-auto md:w-[360px]"
                >
                    <span className="grid size-[34px] flex-none place-items-center rounded-full bg-surface-container-lowest text-on-surface">
                        <Check className="size-4" strokeWidth={2.6} />
                    </span>
                    <span>
                        <b className="text-[15px] font-semibold">{shown === "done" ? "You're all set" : "Tour skipped"}</b>
                        <span className="mt-0.5 block text-[13.5px] leading-snug text-white/75">Take the tour again any time from Settings.</span>
                    </span>
                </motion.div>
            )}
        </AnimatePresence>
    );
}
