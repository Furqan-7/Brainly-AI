import { prisma } from "db";
import { safeGet } from "../lib/safeFetch";
import { persistBuffer, deleteStoredFile } from "../lib/storage";
import { fetchReelPage } from "./reel";
import { fetchTikTokOembed } from "./tiktok";

/**
 * Instagram and TikTok thumbnails can't be shown straight from their CDNs: the links are signed
 * and expire within days, and Instagram's CDN sends `Cross-Origin-Resource-Policy: same-origin`,
 * which stops browsers from drawing them on any other site. So we keep our own copy and serve it.
 */
export const STORED_THUMBNAIL_TYPES = new Set(["reel", "tiktok"]);

const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 8_000;
/** After a failed backfill, wait this long before asking Instagram / TikTok again */
const RETRY_AFTER_MS = 24 * 60 * 60 * 1000;
const EXT: Record<string, string> = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif", "image/avif": ".avif", "image/heic": ".heic" };

/**
 * When a signed CDN link stops working, read from its own query string: Instagram/Facebook put a
 * hex unix time in `oe`, TikTok a decimal one in `x-expires`. Null when the link doesn't say.
 */
export function cdnLinkExpiry(url: string): number | null {
    try {
        const q = new URL(url).searchParams;
        const oe = q.get("oe");
        if (oe && /^[0-9a-f]{6,10}$/i.test(oe)) return parseInt(oe, 16) * 1000;
        const xe = q.get("x-expires");
        if (xe && /^\d{9,11}$/.test(xe)) return Number(xe) * 1000;
    } catch { /* not a URL */ }
    return null;
}

/** Downloads an image and stores it; returns the stored file_path, or null if it isn't an image. */
export async function saveThumbnail(imageUrl: string | null | undefined): Promise<string | null> {
    if (!imageUrl) return null;
    const expiry = cdnLinkExpiry(imageUrl);
    if (expiry !== null && expiry < Date.now()) return null; // no point asking for a dead link
    try {
        const res = await safeGet<ArrayBuffer>(imageUrl, {
            responseType: "arraybuffer",
            timeout: DOWNLOAD_TIMEOUT_MS,
            maxContentLength: MAX_THUMBNAIL_BYTES,
            headers: { Accept: "image/avif,image/webp,image/*,*/*;q=0.8" },
        });
        const mime = String(res.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
        if (!mime.startsWith("image/")) return null;
        const data = Buffer.from(res.data);
        if (data.length === 0) return null;
        return await persistBuffer(data, EXT[mime] ?? ".jpg", mime, "thumbnails");
    } catch (error) {
        console.log("Could not save thumbnail " + (error instanceof Error ? error.message : error));
        return null;
    }
}

/** A thumbnail link fresh from the source, for when the one saved at ingest has expired. */
export async function freshThumbnailUrl(type: string, sourceUrl: string | null): Promise<string | null> {
    if (!sourceUrl) return null;
    if (type === "reel") return (await fetchReelPage(sourceUrl)).thumbnail;
    if (type === "tiktok") return (await fetchTikTokOembed(sourceUrl)).thumbnail;
    return null;
}

// ─── Backfill for videos saved before copies were kept ──────────────────────────────────────

const queued = new Set<number>();
const queue: number[] = [];
let running = false;

/** True when this memory may be backfilled now (not tried and failed within the last day). */
export function shouldBackfill(meta: Record<string, unknown>): boolean {
    if (meta.thumbnail_file) return false;
    const failedAt = typeof meta.thumbnail_failed_at === "string" ? Date.parse(meta.thumbnail_failed_at) : NaN;
    return !(failedAt && Date.now() - failedAt < RETRY_AFTER_MS);
}

/**
 * Fetches a stored copy in the background, one memory at a time, so viewing a page full of old
 * reels never waits on (or floods) Instagram. The next view picks up the copy.
 */
export function queueThumbnailBackfill(memoryId: number) {
    if (queued.has(memoryId) || queued.size >= 500) return;
    queued.add(memoryId);
    queue.push(memoryId);
    if (!running) void drain();
}

async function drain() {
    running = true;
    try {
        for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
            try {
                await backfillOne(id);
            } catch (error) {
                console.log("Thumbnail backfill failed " + (error instanceof Error ? error.message : error));
            } finally {
                queued.delete(id);
            }
        }
    } finally {
        running = false;
    }
}

async function backfillOne(id: number) {
    const memory = await prisma.memories.findUnique({ where: { id }, select: { type: true, source_url: true, metadata: true } });
    if (!memory || !STORED_THUMBNAIL_TYPES.has(memory.type)) return;
    const meta = (memory.metadata ?? {}) as Record<string, any>;
    if (!shouldBackfill(meta)) return;

    // The saved CDN link may still work; if not, ask the source for a fresh one
    const file = (await saveThumbnail(meta.thumbnail_url)) ?? (await saveThumbnail(await freshThumbnailUrl(memory.type, memory.source_url)));

    // Merge into the latest metadata so an edit made meanwhile isn't lost
    const latest = await prisma.memories.findUnique({ where: { id }, select: { metadata: true } });
    if (!latest) {
        await deleteStoredFile(file);
        return;
    }
    const latestMeta = (latest.metadata ?? {}) as Record<string, any>;
    if (latestMeta.thumbnail_file) {
        await deleteStoredFile(file);
        return;
    }
    const next = file
        ? { ...latestMeta, thumbnail_file: file, thumbnail_failed_at: undefined }
        : { ...latestMeta, thumbnail_failed_at: new Date().toISOString() };
    await prisma.memories.update({ where: { id }, data: { metadata: JSON.parse(JSON.stringify(next)) } });
}
