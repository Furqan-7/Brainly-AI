"use client";

import { useInterests, type Interest } from "./store";

/** How to save each kind of thing, for the empty Library. */
const TIPS: Record<Interest, string> = {
    reels: "In Instagram, tap Share on a reel, then Brainly.",
    youtube: "Copy a YouTube link and paste it anywhere in Brainly.",
    tweets: "Share a post from X to Brainly, or paste its link.",
    articles: "Save the article you're reading with the browser extension.",
    pdfs: "Drop a PDF anywhere on this page.",
    recipes: "Save recipe reels and pages, then ask “what can I cook tonight?”",
    notes: "Write a quick note from Add memory.",
    code: "Paste a GitHub or docs link to keep it with the rest.",
};

/** Up to three tips for what they said they save most on the welcome screens. */
export function InterestTips({ userId }: { userId: number | undefined }) {
    const picked = useInterests(userId).slice(0, 3);
    if (!picked.length) return null;
    return (
        <ul className="m-0 grid list-none gap-2 p-0">
            {picked.map((id) => (
                <li key={id} className="flex items-start gap-2.5 text-[14.5px] leading-snug">
                    <span className="mt-[7px] size-1.5 flex-none rounded-full bg-primary" aria-hidden="true" />
                    {TIPS[id]}
                </li>
            ))}
        </ul>
    );
}
