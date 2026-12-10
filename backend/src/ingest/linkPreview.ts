import * as cheerio from "cheerio";
import { safeGet } from "../lib/safeFetch";
import { youtubeId } from "../lib/urls";
import { youtubeThumbnail } from "./youtube";
import { fetchReelPage } from "./reel";
import { fetchTikTokOembed } from "./tiktok";

/**
 * A quick look at a link before it is saved, for the add box: what it is, its title, who made it
 * and a picture. Only light requests (oEmbed, a page's Open Graph tags), never a transcript.
 */
export interface LinkPreview {
    type: string;
    title: string | null;
    author: string | null;
    siteName: string | null;
    description: string | null;
    /** An image URL, or a data: URL for CDNs that can't be shown on other sites (Instagram, TikTok) */
    image: string | null;
}

const STEP_TIMEOUT_MS = 5_000;
const TOTAL_TIMEOUT_MS = 7_000;
const MAX_INLINE_IMAGE_BYTES = 400 * 1024;
const MAX_PAGE_BYTES = 3 * 1024 * 1024;

const clean = (s: string | null | undefined, max = 300) => {
    const t = s?.replace(/\s+/g, " ").trim();
    return t ? t.slice(0, max) : null;
};

/** Downloads a small image and returns it as a data: URL, or null if it isn't one. */
async function inlineImage(url: string | null): Promise<string | null> {
    if (!url) return null;
    try {
        const res = await safeGet<ArrayBuffer>(url, { responseType: "arraybuffer", timeout: STEP_TIMEOUT_MS, maxContentLength: MAX_INLINE_IMAGE_BYTES });
        const mime = String(res.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
        if (!mime.startsWith("image/") || mime === "image/svg+xml") return null;
        return `data:${mime};base64,${Buffer.from(res.data).toString("base64")}`;
    } catch {
        return null;
    }
}

async function previewYoutube(url: string): Promise<Omit<LinkPreview, "type">> {
    const id = youtubeId(url);
    const watchUrl = id ? `https://www.youtube.com/watch?v=${id}` : url;
    const data = await safeGet(`https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`, { timeout: STEP_TIMEOUT_MS })
        .then((r) => r.data)
        .catch(() => null);
    return { title: clean(data?.title), author: clean(data?.author_name), siteName: "YouTube", description: null, image: youtubeThumbnail(watchUrl) };
}

async function previewReel(url: string): Promise<Omit<LinkPreview, "type">> {
    const page = await fetchReelPage(url, STEP_TIMEOUT_MS);
    const caption = clean(page.caption, 600);
    return {
        // The caption's first line usually says what the reel is
        title: clean(page.caption.split("\n").find((l) => l.trim()), 140),
        author: page.author || null,
        siteName: "Instagram",
        description: caption,
        image: await inlineImage(page.thumbnail),
    };
}

async function previewTikTok(url: string): Promise<Omit<LinkPreview, "type">> {
    const data = await fetchTikTokOembed(url, STEP_TIMEOUT_MS);
    return {
        title: clean(data.caption.split("\n").find((l) => l.trim()), 140),
        author: data.author || null,
        siteName: "TikTok",
        description: clean(data.caption, 600),
        image: await inlineImage(data.thumbnail),
    };
}

async function previewTweet(url: string): Promise<Omit<LinkPreview, "type">> {
    const data = await safeGet(`https://publish.twitter.com/oembed?omit_script=1&dnt=true&url=${encodeURIComponent(url)}`, { timeout: STEP_TIMEOUT_MS })
        .then((r) => r.data)
        .catch(() => null);
    const text = data?.html ? clean(cheerio.load(data.html)("blockquote p").first().text(), 600) : null;
    const handle = url.match(/(?:x|twitter)\.com\/([^/]+)\/status/i)?.[1] ?? null;
    return { title: clean(text, 140), author: handle ?? clean(data?.author_name), siteName: "X", description: text, image: null };
}

async function previewPage(url: string): Promise<Omit<LinkPreview, "type">> {
    const { data, headers } = await safeGet<string>(url, {
        responseType: "text",
        timeout: STEP_TIMEOUT_MS,
        maxContentLength: MAX_PAGE_BYTES,
        headers: { Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "Accept-Language": "en-US,en;q=0.9" },
    });
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (!String(headers["content-type"] ?? "").includes("html")) {
        return { title: null, author: null, siteName: host, description: null, image: null };
    }
    const $ = cheerio.load(String(data));
    const meta = (name: string) => $(`meta[property="${name}"], meta[name="${name}"]`).attr("content")?.trim() || null;
    let image = meta("og:image") ?? meta("twitter:image");
    try {
        image = image ? new URL(image, url).href : null;
    } catch {
        image = null;
    }
    return {
        title: clean(meta("og:title") ?? meta("twitter:title") ?? $("title").first().text(), 200),
        author: clean(meta("author") ?? meta("article:author"), 80),
        siteName: clean(meta("og:site_name"), 60) ?? host,
        description: clean(meta("og:description") ?? meta("description"), 400),
        image: image && /^https?:/.test(image) ? image : null,
    };
}

const cache = new Map<string, { at: number; value: LinkPreview }>();
const CACHE_MS = 10 * 60 * 1000;

/** A preview of one link of the given (already detected) type. Never throws: on failure only the type is known. */
export async function previewLink(url: string, type: string): Promise<LinkPreview> {
    const key = `${type} ${url}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

    const empty: LinkPreview = { type, title: null, author: null, siteName: null, description: null, image: null };
    const fetcher = type === "youtube" ? previewYoutube : type === "reel" ? previewReel : type === "tiktok" ? previewTikTok : type === "tweet" ? previewTweet : previewPage;
    let timer: NodeJS.Timeout | undefined;
    const value = await Promise.race([
        fetcher(url).then((p) => ({ ...p, type })),
        new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), TOTAL_TIMEOUT_MS); }),
    ])
        .catch(() => null)
        .finally(() => clearTimeout(timer));

    const result = value ?? (type === "youtube" ? { ...empty, siteName: "YouTube", image: youtubeThumbnail(url) } : empty);
    if (value) {
        if (cache.size > 300) cache.clear();
        cache.set(key, { at: Date.now(), value: result });
    }
    return result;
}
