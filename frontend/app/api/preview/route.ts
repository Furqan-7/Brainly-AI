import type { NextRequest } from "next/server";
import { BACKEND_URL } from "../../lib/site";
import { isPublicHost, parsePublicUrl } from "../../lib/safeUrl";
import { screenshotSite } from "../../lib/screenshot";

/**
 * GET /api/preview?url=https://example.com
 * A screenshot of a saved website, like the previews Vercel shows for deployments. Rendered with
 * headless Chrome on first request, then served from the CDN cache.
 */
export const runtime = "nodejs";
export const maxDuration = 30;

const AUTH_COOKIE = "brainly_token";

function fail(status: number, message: string, cacheSeconds = 0) {
    return new Response(message, {
        status,
        headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": cacheSeconds ? `public, max-age=${cacheSeconds}, s-maxage=${cacheSeconds}` : "no-store",
        },
    });
}

/** Sessions this server instance has checked recently, so a page of previews asks the API once */
const checkedSessions = new Map<string, { ok: boolean; at: number }>();
const SESSION_CHECK_TTL_MS = 5 * 60 * 1000;

/** Only signed-in users can trigger new screenshots, so the endpoint can't be used as a free screenshot API. */
async function isSignedIn(req: NextRequest) {
    const token = req.cookies.get(AUTH_COOKIE)?.value;
    if (!token) return false;
    const cached = checkedSessions.get(token);
    if (cached && Date.now() - cached.at < SESSION_CHECK_TTL_MS) return cached.ok;
    try {
        const ask = (path: string) => fetch(`${BACKEND_URL}${path}`, {
            headers: { cookie: `${AUTH_COOKIE}=${token}` },
            cache: "no-store",
            signal: AbortSignal.timeout(10_000),
        });
        let res = await ask("/api/session");
        // An API deployed before /api/session existed: use the older, heavier check
        if (res.status === 404) res = await ask("/api/me");
        // Only a definite answer is remembered; a timeout or outage is asked again next time
        if (res.ok || res.status === 401) {
            if (checkedSessions.size > 1000) checkedSessions.clear();
            checkedSessions.set(token, { ok: res.ok, at: Date.now() });
        }
        return res.ok;
    } catch {
        return false;
    }
}

export async function GET(req: NextRequest) {
    const url = parsePublicUrl(req.nextUrl.searchParams.get("url"));
    if (!url) return fail(400, "A public http(s) URL is required", 86400);
    // Both checks are network calls, so run them together
    const [signedIn, publicHost] = await Promise.all([isSignedIn(req), isPublicHost(url.hostname)]);
    if (!signedIn) return fail(401, "Sign in to load website previews");
    if (!publicHost) return fail(400, "That address isn't public", 86400);

    try {
        const image = await screenshotSite(url);
        return new Response(Buffer.from(image), {
            headers: {
                "Content-Type": "image/jpeg",
                // Browsers keep it a day; Vercel's CDN keeps it a week and refreshes it in the background
                "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000",
            },
        });
    } catch (err) {
        console.error("[preview] screenshot failed", url.href, err);
        // Cached briefly so a broken site isn't re-rendered on every page view
        return fail(502, "Couldn't capture this website", 3600);
    }
}
