"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { encode } from "uqr";
import { ArrowUpRight, Check } from "lucide-react";
import { Logo } from "@/app/components/landing/ui";
import { useInstall } from "@/app/components/pwa";
import { ArtTile, SavesArt, type WayArt } from "./art";
import { INTERESTS, setInterests, setStage, type Interest } from "./store";

/**
 * The three welcome screens shown right after sign-up: what Brainly is, the ways to save, and what
 * they save most. Finishing or skipping hands over to the guided tour (except "Skip the tour").
 * Full screen on phones; a full page with wider layouts on laptops.
 */
export function Welcome({ userId, isPro }: { userId: number; isPro: boolean }) {
    const [step, setStep] = useState(0);
    const [picked, setPicked] = useState<Interest[]>([]);

    const finish = (tour: boolean) => {
        if (picked.length) setInterests(userId, picked);
        setStage(userId, tour ? "tour" : "done");
    };
    const next = () => (step < 2 ? setStep(step + 1) : finish(true));
    const toggle = (id: Interest) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

    return (
        <div role="dialog" aria-modal="true" aria-label="Welcome to Brainly" className="fixed inset-0 z-[60] overflow-y-auto bg-lp-paper text-on-surface">
            <div className="mx-auto flex min-h-full w-full max-w-[1160px] flex-col px-6 pt-5 pb-8 md:px-12 md:pt-8 md:pb-12">
                <header className="flex items-center justify-between">
                    <Logo />
                    <div className="flex items-center gap-6">
                        <Dots step={step} className="hidden md:flex" />
                        <button type="button" onClick={() => finish(true)} className="text-[15px] text-on-surface-variant transition-colors hover:text-on-surface">
                            Skip
                        </button>
                    </div>
                </header>

                <AnimatePresence mode="wait">
                    <motion.div
                        key={step}
                        initial={{ opacity: 0, x: 24 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -24 }}
                        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                        className="flex flex-1 flex-col"
                    >
                        {step === 0 && <WhatItIs onNext={next} />}
                        {step === 1 && <WaysToSave onNext={next} isPro={isPro} />}
                        {step === 2 && <WhatYouSave picked={picked} onToggle={toggle} onTour={() => finish(true)} onSkip={() => finish(false)} />}
                    </motion.div>
                </AnimatePresence>
            </div>
        </div>
    );
}

function Dots({ step, className = "" }: { step: number; className?: string }) {
    return (
        <span className={`items-center gap-[5px] ${className || "flex"}`} aria-label={`Step ${step + 1} of 3`}>
            {[0, 1, 2].map((i) => (
                <span key={i} className={`h-1.5 rounded-full transition-all duration-300 ${i === step ? "w-[18px] bg-on-surface" : "w-1.5 bg-outline-variant"}`} />
            ))}
        </span>
    );
}

const heading = "font-headline text-[32px] leading-[1.1] font-normal tracking-[-0.02em] text-balance md:text-[46px]";
const lead = "mt-3 max-w-[46ch] text-[15.5px] leading-[1.55] text-on-surface-variant md:text-[17px]";
const primary = "flex h-[52px] items-center justify-center rounded-xl bg-primary-container px-7 text-[15px] font-medium text-white transition-colors hover:bg-black";

function WhatItIs({ onNext }: { onNext: () => void }) {
    return (
        <div className="flex flex-1 flex-col md:grid md:grid-cols-2 md:items-center md:gap-14">
            <div className="grid flex-1 place-items-center py-6 md:order-2 md:h-[540px] md:rounded-[32px] md:border md:border-outline-variant/60 md:bg-surface-container">
                <SavesArt className="md:scale-125" />
            </div>
            <div className="md:order-1">
                <Dots step={0} className="mb-5 flex md:hidden" />
                <p className="mb-4 hidden text-[12px] font-semibold tracking-[0.12em] text-on-surface-variant uppercase md:block">Welcome to Brainly</p>
                <h2 className={heading}>
                    Save it once.
                    <br />
                    Find it forever.
                </h2>
                <p className={lead}>Brainly keeps the reels, videos, tweets and articles you save, and lets you ask about them later.</p>
                <button type="button" onClick={onNext} className={`${primary} mt-7 w-full md:w-auto`}>
                    Continue
                </button>
            </div>
        </div>
    );
}

type Way = { art: WayArt; title: string; phone: string; laptop: string; pro?: boolean };

const WAYS: Way[] = [
    { art: "share", title: "Share from any app", phone: "In Instagram, YouTube or X, tap Share, then Brainly.", laptop: "Install Brainly on your phone, then tap Share in Instagram, YouTube or X and pick Brainly." },
    { art: "extension", title: "Browser extension", phone: "Save the page you're on in one click, on your computer.", laptop: "Save the page you're on in one click, or right-click a link." },
    { art: "paste", title: "Paste a link", phone: "Tap + at the top of Brainly and paste.", laptop: "Click Add memory, or just paste a link anywhere in Brainly." },
    { art: "ai", title: "Claude & ChatGPT", phone: "Ask about your saves from there.", laptop: "Connect once, then ask about your saves from those apps.", pro: true },
];

function WaysToSave({ onNext, isPro }: { onNext: () => void; isPro: boolean }) {
    return (
        <div className="flex flex-1 flex-col pt-8 md:justify-center md:pt-0">
            <div className="md:flex md:items-end md:justify-between md:gap-8">
                <div>
                    <Dots step={1} className="mb-5 flex md:hidden" />
                    <h2 className={heading}>Save from anywhere</h2>
                    <p className={lead}>Four ways in. Set them up now or later.</p>
                </div>
                <button type="button" onClick={onNext} className={`${primary} hidden flex-none md:flex`}>
                    Continue
                </button>
            </div>

            <ul className="mt-6 grid gap-2.5 md:mt-9 md:grid-cols-4 md:gap-4">
                {WAYS.map((way) => (
                    <li
                        key={way.art}
                        className="flex items-center gap-3.5 rounded-[18px] border border-outline-variant/70 bg-surface-container-lowest py-3 pr-3.5 pl-3 md:flex-col md:items-start md:gap-4 md:rounded-[22px] md:p-5"
                    >
                        <span className="md:hidden">
                            <ArtTile art={way.art} />
                        </span>
                        <span className="hidden md:block">
                            <ArtTile art={way.art} large />
                        </span>
                        <span className="grid min-w-0 flex-1 gap-0.5 md:flex-none md:gap-1">
                            <span className="text-[15px] font-semibold md:text-[17px]">
                                {way.title}
                                {way.pro && !isPro && (
                                    <span className="ml-1.5 rounded-full border border-outline-variant px-1.5 py-px align-[2px] text-[10.5px] font-bold tracking-[0.06em] text-on-surface-variant">PRO</span>
                                )}
                            </span>
                            <span className="text-[13px] leading-snug text-on-surface-variant md:hidden">{way.phone}</span>
                            <span className="hidden text-[14.5px] leading-normal text-on-surface-variant md:block">{way.laptop}</span>
                        </span>
                        {way.art === "share" && <PhoneInstall />}
                        {way.art === "share" && <PhoneQr />}
                        {way.art === "extension" && <NewTabLink href="/extension">Connect the extension</NewTabLink>}
                        {way.art === "ai" && <NewTabLink href="/connect">See how</NewTabLink>}
                    </li>
                ))}
            </ul>

            <div className="flex-1 md:hidden" />
            <button type="button" onClick={onNext} className={`${primary} mt-8 w-full md:hidden`}>
                Continue
            </button>
        </div>
    );
}

/** On a phone: install Brainly so it shows up in the Share menu. */
function PhoneInstall() {
    const { state, install } = useInstall();
    const [hint, setHint] = useState(false);
    if (state === "installed") {
        return (
            <span className="flex flex-none items-center gap-1 text-[13px] font-medium text-secondary md:hidden">
                <Check className="size-3.5" /> Installed
            </span>
        );
    }
    return (
        <span className="relative flex-none md:hidden">
            <button
                type="button"
                onClick={() => (state === "available" ? void install() : setHint((h) => !h))}
                className="h-8 rounded-[10px] bg-primary-container px-3 text-[13px] font-semibold text-white"
            >
                Install
            </button>
            {hint && (
                <span className="absolute top-10 right-0 z-10 w-[230px] rounded-xl bg-on-surface p-3 text-[12.5px] leading-snug text-white shadow-lg">
                    {state === "ios" ? "In Safari, tap Share, then “Add to Home Screen”." : "Open the ⋮ menu in Chrome, then “Add to home screen”."}
                </span>
            )}
        </span>
    );
}

/** On a laptop: a QR code that opens Brainly on the phone, to install it there. */
function PhoneQr() {
    const url = typeof window === "undefined" ? "" : window.location.origin;
    const qr = url ? encode(url, { border: 0 }) : null;
    return (
        <span className="hidden w-full items-center gap-3 rounded-xl border border-dashed border-outline-variant p-2.5 md:flex">
            {qr && (
                <svg viewBox={`0 0 ${qr.size} ${qr.size}`} className="size-14 flex-none" shapeRendering="crispEdges" role="img" aria-label="QR code for Brainly">
                    <path
                        fill="currentColor"
                        d={qr.data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("")}
                    />
                </svg>
            )}
            <span className="text-[12.5px] leading-snug text-on-surface-variant">Scan with your phone camera to open Brainly there and install it.</span>
        </span>
    );
}

function NewTabLink({ href, children }: { href: string; children: React.ReactNode }) {
    return (
        <a
            href={href}
            target="_blank"
            rel="noopener"
            className="hidden h-8 items-center gap-1 rounded-[10px] border border-outline-variant bg-surface-container-lowest px-3 text-[13px] font-semibold transition-colors hover:border-on-surface md:inline-flex"
        >
            {children}
            <ArrowUpRight className="size-3.5" />
        </a>
    );
}

function WhatYouSave({ picked, onToggle, onTour, onSkip }: { picked: Interest[]; onToggle: (id: Interest) => void; onTour: () => void; onSkip: () => void }) {
    return (
        <div className="flex flex-1 flex-col pt-8 md:items-center md:justify-center md:pt-0 md:text-center">
            <Dots step={2} className="mb-5 flex md:hidden" />
            <h2 className={heading}>What do you save most?</h2>
            <p className={lead}>Pick a few. We&apos;ll show the right tips first.</p>
            <div className="mt-6 flex max-w-[660px] flex-wrap gap-2.5 md:mt-8 md:justify-center">
                {INTERESTS.map(({ id, label }) => {
                    const on = picked.includes(id);
                    return (
                        <button
                            key={id}
                            type="button"
                            aria-pressed={on}
                            onClick={() => onToggle(id)}
                            className={`flex items-center gap-2 rounded-[14px] border px-4 py-[11px] text-[15px] font-medium transition-colors ${on ? "border-on-surface bg-primary-container text-white" : "border-outline-variant bg-surface-container-lowest hover:border-on-surface/50"}`}
                        >
                            {on && <Check className="size-[15px]" />}
                            {label}
                        </button>
                    );
                })}
            </div>
            <div className="flex-1 md:hidden" />
            <button type="button" onClick={onTour} className={`${primary} mt-8 w-full md:mt-10 md:w-auto md:px-9`}>
                Show me around
            </button>
            <button type="button" onClick={onSkip} className="mt-3 py-1 text-[14px] text-on-surface-variant transition-colors hover:text-on-surface">
                Skip the tour
            </button>
        </div>
    );
}
