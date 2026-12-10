"use client";

import { useEffect, useState } from "react";
import type { PriceTier } from "../lib/pricing";

type Region = { country: string | null; tier: PriceTier };

/** Asked once per page load and shared by every price on the page */
let request: Promise<Region> | null = null;

/** The visitor's price tier; the standard price until it's known (or if the lookup fails). */
export function usePriceTier(): Region {
    const [region, setRegion] = useState<Region>({ country: null, tier: "standard" });
    useEffect(() => {
        request ??= fetch("/api/pricing")
            .then((res) => (res.ok ? res.json() : { country: null, tier: "standard" }))
            .catch(() => ({ country: null, tier: "standard" as const }));
        let cancelled = false;
        void request.then((r) => !cancelled && setRegion(r));
        return () => {
            cancelled = true;
        };
    }, []);
    return region;
}
