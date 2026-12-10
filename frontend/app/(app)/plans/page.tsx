"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Sparkles } from "lucide-react";
import { PageHeader, useShell } from "../AppShell";
import { BrandLogo, type LogoName } from "@/app/components/brand/logos";
import { registerProInterest } from "@/app/services/api";
import { countryName, proPrice } from "@/app/lib/pricing";
import { usePriceTier } from "@/app/hooks/usePriceTier";

// Limits mirror backend/src/lib/plans.ts; Pro's price comes from app/lib/pricing.ts (by region)
const PLANS = {
    free: { label: "Free", maxMemories: 200, chatsPerDay: 30, maxUploadMb: 10 },
    premium: { label: "Pro", maxMemories: 5000, chatsPerDay: 500, maxUploadMb: 25 },
} as const;

const SOURCES: LogoName[] = ["Instagram", "YouTube", "TikTok", "X", "LinkedIn", "Notion", "GoogleDocs"];
const BRAND: Partial<Record<LogoName, string>> = {
    Instagram: "#E4405F", YouTube: "#FF0000", LinkedIn: "#0A66C2", GoogleDocs: "#4285F4",
};
const SHARED = [
    "All nine kinds of saves",
    "Browser extension and share from your phone",
    "Answers with sources",
    "Unlimited plain searches",
    "Collections and public links",
    "Knowledge graph, Rediscover and duplicate finder",
];

const FAQ = [
    ["What happens when I hit a limit?", "Nothing is lost. You can still search, read and organise everything; new saves and AI answers wait until you upgrade or the daily answers reset at midnight UTC."],
    ["Can I cancel any time?", "Yes. Pro runs to the end of the period you paid for, then you're back on Free with all your saves kept."],
    ["Is anything locked to Pro?", "Only connecting AI assistants like Claude and ChatGPT. Everything else is on both plans; Pro gives you more room, more AI answers a day and bigger uploads."],
    ["Why is the price different in my country?", "Pro costs less in regions where $9 is a lot to pay, so it's fair everywhere. The price is set by where you are when you pay."],
] as const;

function Meter({ label, used, limit, unit }: { label: string; used: number; limit: number; unit?: string }) {
    const pct = Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));
    const tone = pct > 90 ? "bg-error" : pct > 75 ? "bg-amber-500" : "bg-on-surface";
    return (
        <div className="grid gap-2">
            <div className="flex items-baseline justify-between gap-4">
                <span className="text-[14.5px]">{label}</span>
                <span className="text-[13.5px] tabular-nums text-on-surface-variant">
                    <b className={`font-medium ${pct > 90 ? "text-error" : "text-on-surface"}`}>{used.toLocaleString()}</b> of {limit.toLocaleString()}{unit}
                </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-on-surface/10">
                <div className={`h-full rounded-full transition-[width] duration-700 ${tone}`} style={{ width: `${Math.max(pct, 1.5)}%` }} />
            </div>
        </div>
    );
}

function Limit({ value, label, highlight }: { value: string; label: string; highlight?: boolean }) {
    return (
        <li className="flex items-baseline justify-between gap-3 border-t border-outline-variant/70 py-2.5 text-[14px] first:border-t-0">
            <span className="text-on-surface-variant">{label}</span>
            <b className={`font-medium tabular-nums ${highlight ? "text-on-surface" : ""}`}>{value}</b>
        </li>
    );
}

/** The plans, for people who are signed in (the landing page sends them straight into the app). */
export default function PlansPage() {
    const { me, refreshMe } = useShell();
    const [billing, setBilling] = useState<"month" | "year">("year");
    const [request, setRequest] = useState<"idle" | "sending" | "failed">("idle");
    const { tier, country } = usePriceTier();
    if (!me) return null;
    const regional = tier !== "standard" ? countryName(country) : null;
    const asked = me.user.proInterest === true;

    // Payments aren't open yet: put them on the list to be emailed when Pro launches
    const askForPro = async () => {
        setRequest("sending");
        try {
            await registerProInterest(billing);
            await refreshMe();
            setRequest("idle");
        } catch {
            setRequest("failed");
        }
    };

    const pro = me.plan.name === "premium";
    const memoriesPct = me.usage.memoryCount / Math.max(me.plan.maxMemories, 1);

    return (
        <>
            <PageHeader eyebrow="Plans" title={pro ? "You're on Pro." : "Upgrade when your brain fills up."}>
                Pro gives you more room, more AI answers a day, bigger files, and connects Brainly to Claude and ChatGPT.
            </PageHeader>

            {/* Where you are now */}
            <section className="mb-8 grid gap-5 rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 sm:p-6 md:grid-cols-[1fr_auto] md:items-center md:gap-10">
                <div className="grid gap-4">
                    <span className="flex flex-wrap items-center gap-2 text-[12px] tracking-[0.05em] text-on-surface-variant uppercase">
                        Your usage
                        <span className="rounded-md bg-surface-container-high px-2 py-1 text-[11px] tracking-normal normal-case text-on-surface">
                            {pro ? "Pro plan" : "Free plan"}
                        </span>
                        {!pro && memoriesPct >= 0.75 && (
                            <span className="normal-case tracking-normal text-error">Your brain is almost full</span>
                        )}
                    </span>
                    <Meter label="Saved memories" used={me.usage.memoryCount} limit={me.plan.maxMemories} />
                    <Meter label="AI answers today" used={me.usage.chatsToday} limit={me.plan.chatsPerDay} />
                </div>
                <p className="max-w-[30ch] text-[13.5px] leading-[1.55] text-on-surface-variant">
                    Uploads up to <b className="font-medium text-on-surface">{me.plan.maxUploadMb} MB</b>. AI answers reset every day at midnight UTC; plain searches are always unlimited.
                </p>
            </section>

            {/* Billing period */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-headline text-xl font-normal">Choose a plan</h2>
                <div className="inline-flex overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest p-0.5" role="group" aria-label="Billing period">
                    {(["month", "year"] as const).map((b) => (
                        <button
                            key={b}
                            type="button"
                            aria-pressed={billing === b}
                            onClick={() => setBilling(b)}
                            className={`rounded-[10px] px-3.5 py-2 text-[13px] leading-none transition-colors ${billing === b ? "bg-primary-container text-white" : "text-on-surface-variant hover:text-on-surface"}`}
                        >
                            {b === "month" ? "Monthly" : "Yearly · 2 months free"}
                        </button>
                    ))}
                </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
                {(["free", "premium"] as const).map((key) => {
                    const plan = PLANS[key];
                    const current = me.plan.name === key;
                    const isPro = key === "premium";
                    return (
                        <article
                            key={key}
                            className={`relative grid content-start gap-5 rounded-2xl bg-surface-container-lowest p-5 sm:p-6 ${isPro ? "border-[1.5px] border-on-surface shadow-[0_24px_50px_-36px_rgba(60,35,20,0.55)]" : "border border-outline-variant"}`}
                        >
                            <div className="flex items-center justify-between gap-3">
                                <h3 className="font-headline text-[1.9rem] leading-none font-normal tracking-[-0.02em]">{plan.label}</h3>
                                {current ? (
                                    <span className="rounded-md bg-surface-container-high px-2.5 py-1.5 text-[11px] leading-none tracking-[0.05em] uppercase">Current plan</span>
                                ) : isPro ? (
                                    <span className="flex items-center gap-1 rounded-md bg-on-surface px-2.5 py-1.5 text-[11px] leading-none tracking-[0.05em] text-white uppercase">
                                        <Sparkles className="size-3" /> For heavy savers
                                    </span>
                                ) : null}
                            </div>

                            <div className="grid gap-1.5">
                                <p className="m-0 font-headline text-[2.9rem] leading-none tracking-[-0.02em]">
                                    {isPro ? proPrice(tier, billing).amount : "$0"}{" "}
                                    <small className="font-body text-[13px] tracking-normal text-on-surface-variant">{isPro ? proPrice(tier, billing).period : "forever"}</small>
                                </p>
                                {isPro && regional && <span className="text-[12.5px] text-on-surface-variant">Price for {regional}</span>}
                            </div>

                            <ul className="m-0 list-none p-0">
                                <Limit label="Saved memories" value={plan.maxMemories.toLocaleString()} highlight={isPro} />
                                <Limit label="AI answers a day" value={plan.chatsPerDay.toLocaleString()} highlight={isPro} />
                                <Limit label="Upload size" value={`${plan.maxUploadMb} MB per file`} highlight={isPro} />
                                <Limit label="Connect Claude and ChatGPT" value={isPro ? "Included" : "Pro only"} highlight={isPro} />
                            </ul>

                            {current ? (
                                <span className="grid h-11 place-items-center rounded-xl border border-outline-variant text-[14px] text-on-surface-variant">
                                    {isPro ? "You're on Pro" : "Your plan"}
                                </span>
                            ) : isPro ? (
                                <div className="grid gap-2">
                                    <button
                                        type="button"
                                        onClick={askForPro}
                                        disabled={request === "sending"}
                                        className="flex h-11 disabled:opacity-60 items-center justify-center gap-2 rounded-xl bg-primary-container text-[14.5px] text-white transition-colors hover:bg-black"
                                    >
                                        Upgrade to Pro <ArrowRight className="size-4" />
                                    </button>
                                    <p className="text-center text-[12.5px] text-on-surface-variant" aria-live="polite">
                                        {request === "failed"
                                            ? "That didn't go through. Try again in a moment."
                                            : asked
                                              ? `You're on the list. We'll email ${me.user.email} as soon as Pro is ready.`
                                              : "Cancel any time. Your saves always stay yours."}
                                    </p>
                                </div>
                            ) : (
                                <span className="grid h-11 place-items-center rounded-xl border border-outline-variant text-[14px] text-on-surface-variant">
                                    Included with every account
                                </span>
                            )}
                        </article>
                    );
                })}
            </div>

            {/* What both plans share */}
            <section className="mt-8 grid gap-5 rounded-2xl border border-outline-variant bg-surface-container-lowest/60 p-5 sm:p-6 md:grid-cols-[220px_1fr] md:gap-10">
                <div className="grid content-start gap-3">
                    <h2 className="font-headline text-xl font-normal">On both plans</h2>
                    <div className="flex flex-wrap gap-2">
                        {SOURCES.map((name) => (
                            <span key={name} className="grid size-8 place-items-center rounded-lg bg-surface-container-high" title={name}>
                                <BrandLogo name={name} size={16} color={BRAND[name]} />
                            </span>
                        ))}
                    </div>
                </div>
                <ul className="m-0 grid list-none gap-x-8 gap-y-2.5 p-0 sm:grid-cols-2">
                    {SHARED.map((item) => (
                        <li key={item} className="flex items-start gap-2.5 text-[14px]">
                            <Check className="mt-0.5 size-4 flex-none text-emerald-600" /> {item}
                        </li>
                    ))}
                </ul>
            </section>

            {/* Questions */}
            <section className="mt-8 grid gap-0 border-t border-outline-variant">
                {FAQ.map(([q, a]) => (
                    <details key={q} className="group border-b border-outline-variant py-4">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] [&::-webkit-details-marker]:hidden">
                            {q}
                            <span className="text-on-surface-variant transition-transform group-open:rotate-45">+</span>
                        </summary>
                        <p className="mt-2.5 max-w-[65ch] text-[14px] leading-[1.6] text-on-surface-variant">{a}</p>
                    </details>
                ))}
            </section>

            <p className="mt-6 text-[13px] text-on-surface-variant">
                Questions about billing? <Link href="/settings" className="underline underline-offset-2 hover:text-on-surface">See your account</Link> or email support.
            </p>
        </>
    );
}
