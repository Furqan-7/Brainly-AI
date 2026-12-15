"use client";

import { useSyncExternalStore } from "react";
import type { Me } from "@/app/types/memory";

/**
 * Where someone is in the first-run flow: the welcome screens, then the guided tour, then done.
 * Kept per account in this browser. Accounts made in the last few days start at the welcome
 * screens; older accounts start at "done" (Settings can replay both).
 */
export type Stage = "welcome" | "tour" | "done";

const NEW_ACCOUNT_DAYS = 3;
const stageKey = (userId: number) => `brainly.onboarding.${userId}`;
const interestsKey = (userId: number) => `brainly.interests.${userId}`;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(cb: () => void) {
    listeners.add(cb);
    window.addEventListener("storage", cb);
    return () => {
        listeners.delete(cb);
        window.removeEventListener("storage", cb);
    };
}

function read(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function write(key: string, value: string) {
    try {
        localStorage.setItem(key, value);
    } catch {
        /* storage blocked: the flow just won't remember */
    }
    emit();
}

function stageOf(me: Me): Stage {
    const saved = read(stageKey(me.user.id));
    if (saved === "welcome" || saved === "tour" || saved === "done") return saved;
    const ageDays = (Date.now() - new Date(me.user.createdAt).getTime()) / 86_400_000;
    return ageDays < NEW_ACCOUNT_DAYS ? "welcome" : "done";
}

/** The signed-in person's stage, or null before there is one to show (server render, no account). */
export function useStage(me: Me | null): Stage | null {
    return useSyncExternalStore(
        subscribe,
        () => (me ? stageOf(me) : null),
        () => null
    );
}

export function setStage(userId: number, stage: Stage) {
    write(stageKey(userId), stage);
}

/** What they said they save most, on the last welcome screen. */
export const INTERESTS = [
    { id: "reels", label: "Instagram reels" },
    { id: "youtube", label: "YouTube videos" },
    { id: "tweets", label: "Tweets" },
    { id: "articles", label: "Articles" },
    { id: "pdfs", label: "PDFs" },
    { id: "recipes", label: "Recipes" },
    { id: "notes", label: "Notes & ideas" },
    { id: "code", label: "Code & GitHub" },
] as const;

export type Interest = (typeof INTERESTS)[number]["id"];

export function setInterests(userId: number, picked: Interest[]) {
    write(interestsKey(userId), picked.join(","));
}

/** The picked interests, in the order they're listed above. */
export function useInterests(userId: number | undefined): Interest[] {
    const raw = useSyncExternalStore(
        subscribe,
        () => (userId ? read(interestsKey(userId)) ?? "" : ""),
        () => ""
    );
    const picked = new Set(raw.split(","));
    return INTERESTS.filter((i) => picked.has(i.id)).map((i) => i.id);
}

/** Fired when the tour ends, so the shell can say where to replay it. Detail: "done" or "skipped". */
export const TOUR_ENDED = "brainly:tour-ended";
