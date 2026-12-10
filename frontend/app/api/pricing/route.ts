import { NextResponse, type NextRequest } from "next/server";
import { tierFor } from "@/app/lib/pricing";

export const dynamic = "force-dynamic";

/** The visitor's country (from the host's IP lookup) and the Pro price tier for it. */
export function GET(req: NextRequest) {
    const raw = req.headers.get("x-vercel-ip-country") ?? req.headers.get("cf-ipcountry");
    // Cloudflare uses XX (unknown) and T1 (Tor)
    const country = raw && /^[A-Z]{2}$/i.test(raw) && !/^(XX|T1)$/i.test(raw) ? raw.toUpperCase() : null;
    return NextResponse.json({ country, tier: tierFor(country) }, { headers: { "Cache-Control": "private, max-age=3600" } });
}
