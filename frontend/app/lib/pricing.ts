/**
 * Pro prices by region (US dollars). The AI behind each user costs about the same everywhere, so
 * richer regions pay a little more and every tier still makes a profit:
 *   standard (US, UK, Canada, Australia, Western Europe and anywhere not listed): $9 / $90 a year
 *   mid (Eastern Europe, Latin America, Middle East, Central Asia, Caucasus):     $7 / $70 a year
 *   low (South Asia, Southeast Asia, Africa):                                     $5 / $50 a year
 * Checkout must charge the same tier (set by card country in the payment provider).
 */

export type PriceTier = "standard" | "mid" | "low";
export type Billing = "month" | "year";

export const PRO_PRICES: Record<PriceTier, { month: number; year: number }> = {
    standard: { month: 9, year: 90 },
    mid: { month: 7, year: 70 },
    low: { month: 5, year: 50 },
};

// ISO 3166-1 alpha-2 country codes
const MID = new Set([
    // Eastern Europe
    "AL", "BA", "BG", "BY", "CZ", "EE", "HR", "HU", "LT", "LV", "MD", "ME", "MK", "PL", "RO", "RS", "RU", "SI", "SK", "UA", "XK",
    // Latin America and the Caribbean
    "AR", "BO", "BR", "BZ", "CL", "CO", "CR", "CU", "DO", "EC", "GT", "GY", "HN", "HT", "JM", "MX", "NI", "PA", "PE", "PY", "SR", "SV", "TT", "UY", "VE",
    // Middle East
    "AE", "BH", "IL", "IQ", "IR", "JO", "KW", "LB", "OM", "PS", "QA", "SA", "SY", "TR", "YE",
    // Central Asia and the Caucasus
    "AM", "AZ", "GE", "KG", "KZ", "TJ", "TM", "UZ",
]);

const LOW = new Set([
    // South Asia
    "AF", "BD", "BT", "IN", "LK", "MV", "NP", "PK",
    // Southeast Asia
    "BN", "ID", "KH", "LA", "MM", "MY", "PH", "SG", "TH", "TL", "VN",
    // Africa
    "AO", "BF", "BI", "BJ", "BW", "CD", "CF", "CG", "CI", "CM", "CV", "DJ", "DZ", "EG", "EH", "ER", "ET", "GA", "GH", "GM", "GN", "GQ", "GW",
    "KE", "KM", "LR", "LS", "LY", "MA", "MG", "ML", "MR", "MU", "MW", "MZ", "NA", "NE", "NG", "RW", "SC", "SD", "SL", "SN", "SO", "SS", "ST",
    "SZ", "TD", "TG", "TN", "TZ", "UG", "ZA", "ZM", "ZW",
]);

export function tierFor(country: string | null | undefined): PriceTier {
    const code = country?.trim().toUpperCase() ?? "";
    if (LOW.has(code)) return "low";
    if (MID.has(code)) return "mid";
    return "standard";
}

const dollars = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

/** What a Pro card shows: the price, what it's per, and (yearly) what's billed */
export function proPrice(tier: PriceTier, billing: Billing): { amount: string; period: string } {
    const { month, year } = PRO_PRICES[tier];
    return billing === "month"
        ? { amount: dollars(month), period: "a month" }
        : { amount: dollars(year / 12), period: `a month, billed ${dollars(year)} a year` };
}

/** "India", from "IN" (for "Price for India") */
export function countryName(country: string | null): string | null {
    if (!country) return null;
    try {
        return new Intl.DisplayNames(["en"], { type: "region" }).of(country.toUpperCase()) ?? null;
    } catch {
        return null;
    }
}
