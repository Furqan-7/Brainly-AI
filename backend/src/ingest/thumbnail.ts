import { prisma } from "db";
import { safeGet } from "../lib/safeFetch";
import { deleteStoredFile, openStoredFile } from "../lib/storage";
import { fetchReelPage } from "./reel";
import { fetchTikTokOembed } from "./tiktok";

/**
 * Instagram and TikTok thumbnails can't be shown straight from their CDNs: the links are signed
 * and expire within days, and Instagram's CDN sends `Cross-Origin-Resource-Policy: same-origin`,
 * which stops browsers from drawing them on any other site. So we keep our own copy and serve it.
 *
 * The copy lives in the database (the Thumbnail table), not on disk: hosts such as Render wipe
 * the disk on every deploy and restart, which left reels pointing at copies that were gone.
 */
export const STORED_THUMBNAIL_TYPES = new Set(["reel", "tiktok"]);

export interface ThumbnailImage {
    data: Buffer;
    mime: string;
}

const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 8_000;
/** After a failed backfill, wait this long before asking Instagram / TikTok again */
const RETRY_AFTER_MS = 6 * 60 * 60 * 1000;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);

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

/** Downloads an image; null when there's no link, it has expired, or the answer isn't an image. */
export async function downloadThumbnail(imageUrl: string | null | undefined): Promise<ThumbnailImage | null> {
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
        // SVG could carry script, and anything else isn't a picture we can show
        if (!IMAGE_TYPES.has(mime)) return null;
        const data = Buffer.from(res.data);
        return data.length > 0 ? { data, mime } : null;
    } catch (error) {
        console.log("Could not download thumbnail " + (error instanceof Error ? error.message : error));
        return null;
    }
}

/** Keeps the image as this memory's thumbnail (replacing any earlier one). */
export async function storeThumbnail(memoryId: number, image: ThumbnailImage) {
    const data = new Uint8Array(image.data);
    await prisma.thumbnail.upsert({
        where: { memoryId },
        create: { memoryId, data, mime: image.mime },
        update: { data, mime: image.mime },
    });
}

/**
 * Keeps a thumbnail when the memory has none yet, trying each link in turn. True when it has one
 * afterwards. Never throws: a missing picture shouldn't fail the save.
 */
export async function captureThumbnail(memoryId: number, imageUrls: (string | null | undefined)[]): Promise<boolean> {
    try {
        if (await prisma.thumbnail.findUnique({ where: { memoryId }, select: { memoryId: true } })) return true;
        for (const url of imageUrls) {
            const image = await downloadThumbnail(url);
            if (!image) continue;
            await storeThumbnail(memoryId, image);
            return true;
        }
    } catch (error) {
        console.log("Could not keep thumbnail " + (error instanceof Error ? error.message : error));
    }
    return false;
}

/** Reads a copy saved on disk / S3 by earlier versions; null when it's gone. */
async function readLegacyFile(filePath: unknown): Promise<ThumbnailImage | null> {
    if (typeof filePath !== "string" || !filePath) return null;
    try {
        const stream = await openStoredFile(filePath);
        const parts: Buffer[] = [];
        let size = 0;
        for await (const part of stream) {
            const buf = Buffer.isBuffer(part) ? part : Buffer.from(part);
            size += buf.length;
            if (size > MAX_THUMBNAIL_BYTES) return null;
            parts.push(buf);
        }
        const data = Buffer.concat(parts);
        const ext = filePath.split(".").pop()?.toLowerCase();
        const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : ext === "avif" ? "image/avif" : "image/jpeg";
        return data.length > 0 ? { data, mime } : null;
    } catch {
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

/** Instagram's own image link for a post (it redirects to the CDN), used when its page gives none. */
export function instagramMediaUrl(sourceUrl: string | null): string | null {
    const code = sourceUrl?.match(/instagram\.com\/(?:[\w.]+\/)?(?:reels?|p|tv)\/([\w-]+)/i)?.[1];
    return code ? `https://www.instagram.com/p/${code}/media/?size=l` : null;
}

// ─── Backfill for videos saved before copies were kept ──────────────────────────────────────

const queued = new Set<number>();
const queue: number[] = [];
let running = false;

/** True when a memory without a copy may be backfilled now (not tried and failed recently). */
export function shouldBackfill(meta: Record<string, unknown>): boolean {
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
    const memory = await prisma.memories.findUnique({
        where: { id },
        select: { type: true, source_url: true, metadata: true, thumbnail: { select: { memoryId: true } } },
    });
    if (!memory || memory.thumbnail || !STORED_THUMBNAIL_TYPES.has(memory.type)) return;
    const meta = (memory.metadata ?? {}) as Record<string, any>;
    if (!shouldBackfill(meta)) return;

    // A copy an earlier version saved on disk / S3, if it's still there; then the CDN link saved
    // at ingest; then a fresh link from the source
    const legacyFile = typeof meta.thumbnail_file === "string" ? meta.thumbnail_file : null;
    let image = await readLegacyFile(legacyFile);
    if (!image) image = await downloadThumbnail(meta.thumbnail_url);
    if (!image) image = await downloadThumbnail(await freshThumbnailUrl(memory.type, memory.source_url));
    if (!image && memory.type === "reel") image = await downloadThumbnail(instagramMediaUrl(memory.source_url));

    // Memory deleted meanwhile: nothing to keep
    const latest = await prisma.memories.findUnique({ where: { id }, select: { metadata: true } });
    if (!latest) return;
    if (image) await storeThumbnail(id, image);

    // Merge into the latest metadata so an edit made meanwhile isn't lost
    const latestMeta = { ...((latest.metadata ?? {}) as Record<string, any>) };
    if (image) {
        delete latestMeta.thumbnail_file;
        delete latestMeta.thumbnail_failed_at;
    } else {
        latestMeta.thumbnail_failed_at = new Date().toISOString();
    }
    await prisma.memories.update({ where: { id }, data: { metadata: latestMeta } });
    // The copy is in the database now, so the old file isn't needed
    if (image && legacyFile) await deleteStoredFile(legacyFile);
}
