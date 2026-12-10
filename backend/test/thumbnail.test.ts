import { beforeEach, describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";

const safeGet = vi.fn();
const openStoredFile = vi.fn();
const deleteStoredFile = vi.fn();
const fetchReelPage = vi.fn();
const prisma = {
    thumbnail: { findUnique: vi.fn(), upsert: vi.fn() },
    memories: { findUnique: vi.fn(), update: vi.fn() },
};
vi.mock("../src/lib/safeFetch", () => ({ safeGet: (...args: unknown[]) => safeGet(...args) }));
vi.mock("../src/lib/storage", () => ({
    openStoredFile: (...args: unknown[]) => openStoredFile(...args),
    deleteStoredFile: (...args: unknown[]) => deleteStoredFile(...args),
}));
vi.mock("../src/ingest/reel", () => ({ fetchReelPage: (...args: unknown[]) => fetchReelPage(...args) }));
vi.mock("../src/ingest/tiktok", () => ({ fetchTikTokOembed: async () => ({ thumbnail: null }) }));
vi.mock("db", () => ({ prisma }));

const { downloadThumbnail, captureThumbnail, cdnLinkExpiry, shouldBackfill, instagramMediaUrl, queueThumbnailBackfill } = await import("../src/ingest/thumbnail");

const hex = (ms: number) => Math.floor(ms / 1000).toString(16);
const jpeg = { headers: { "content-type": "image/jpeg" }, data: new Uint8Array([1, 2, 3]).buffer };
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
    for (const fn of [safeGet, openStoredFile, deleteStoredFile, fetchReelPage, prisma.thumbnail.findUnique, prisma.thumbnail.upsert, prisma.memories.findUnique, prisma.memories.update]) fn.mockReset();
    fetchReelPage.mockResolvedValue({ thumbnail: null });
});

describe("downloadThumbnail", () => {
    it("returns the image bytes and type", async () => {
        safeGet.mockResolvedValue(jpeg);
        const link = `https://scontent.cdninstagram.com/v/t51/abc.jpg?oe=${hex(Date.now() + 86_400_000)}`;
        const image = await downloadThumbnail(link);
        expect(image?.mime).toBe("image/jpeg");
        expect([...image!.data]).toEqual([1, 2, 3]);
    });

    it("skips responses that aren't images, and SVG", async () => {
        safeGet.mockResolvedValue({ headers: { "content-type": "text/html" }, data: new Uint8Array([60]).buffer });
        await expect(downloadThumbnail("https://example.com/login")).resolves.toBeNull();
        safeGet.mockResolvedValue({ headers: { "content-type": "image/svg+xml" }, data: new Uint8Array([60]).buffer });
        await expect(downloadThumbnail("https://example.com/a.svg")).resolves.toBeNull();
    });

    it("returns null when the download fails or there's no link", async () => {
        safeGet.mockRejectedValue(new Error("Request failed with status code 403"));
        await expect(downloadThumbnail("https://scontent.cdninstagram.com/expired.jpg")).resolves.toBeNull();
        await expect(downloadThumbnail(null)).resolves.toBeNull();
    });

    it("doesn't download a CDN link that has already expired", async () => {
        await expect(downloadThumbnail(`https://scontent.cdninstagram.com/abc.jpg?oe=${hex(Date.now() - 60_000)}`)).resolves.toBeNull();
        expect(safeGet).not.toHaveBeenCalled();
    });
});

describe("captureThumbnail", () => {
    it("stores the first link that works in the database", async () => {
        prisma.thumbnail.findUnique.mockResolvedValue(null);
        safeGet.mockRejectedValueOnce(new Error("403")).mockResolvedValueOnce(jpeg);
        await expect(captureThumbnail(7, ["https://cdn.example.com/a.jpg", "https://cdn.example.com/b.jpg"])).resolves.toBe(true);
        expect(prisma.thumbnail.upsert).toHaveBeenCalledWith(expect.objectContaining({
            where: { memoryId: 7 },
            create: expect.objectContaining({ memoryId: 7, mime: "image/jpeg" }),
        }));
    });

    it("keeps an existing copy and never throws", async () => {
        prisma.thumbnail.findUnique.mockResolvedValueOnce({ memoryId: 7 });
        await expect(captureThumbnail(7, ["https://cdn.example.com/a.jpg"])).resolves.toBe(true);
        expect(safeGet).not.toHaveBeenCalled();

        prisma.thumbnail.findUnique.mockRejectedValueOnce(new Error("db down"));
        await expect(captureThumbnail(7, ["https://cdn.example.com/a.jpg"])).resolves.toBe(false);
    });
});

describe("backfill", () => {
    it("moves a copy an earlier version saved on disk into the database", async () => {
        prisma.memories.findUnique
            .mockResolvedValueOnce({ type: "reel", source_url: "https://www.instagram.com/reel/abc/", metadata: { thumbnail_file: "uploads/old.png" }, thumbnail: null })
            .mockResolvedValueOnce({ metadata: { thumbnail_file: "uploads/old.png", context: "kept" } });
        openStoredFile.mockResolvedValue(Readable.from([Buffer.from([9, 9])]));
        queueThumbnailBackfill(101);
        await settle();
        expect(prisma.thumbnail.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ memoryId: 101, mime: "image/png" }) }));
        expect(prisma.memories.update).toHaveBeenCalledWith({ where: { id: 101 }, data: { metadata: { context: "kept" } } });
        expect(deleteStoredFile).toHaveBeenCalledWith("uploads/old.png");
        expect(safeGet).not.toHaveBeenCalled();
    });

    it("fetches a fresh copy when the file on disk is gone (wiped by a redeploy)", async () => {
        prisma.memories.findUnique
            .mockResolvedValueOnce({ type: "reel", source_url: "https://www.instagram.com/reel/abc/", metadata: { thumbnail_file: "uploads/gone.jpg", thumbnail_url: "https://cdn.example.com/old.jpg" }, thumbnail: null })
            .mockResolvedValueOnce({ metadata: { thumbnail_file: "uploads/gone.jpg" } });
        openStoredFile.mockRejectedValue(new Error("ENOENT"));
        safeGet.mockRejectedValueOnce(new Error("403")).mockResolvedValueOnce(jpeg);
        fetchReelPage.mockResolvedValue({ thumbnail: "https://cdn.example.com/fresh.jpg" });
        queueThumbnailBackfill(102);
        await settle();
        expect(safeGet.mock.calls.map((c) => c[0])).toEqual(["https://cdn.example.com/old.jpg", "https://cdn.example.com/fresh.jpg"]);
        expect(prisma.thumbnail.upsert).toHaveBeenCalled();
        expect(prisma.memories.update).toHaveBeenCalledWith({ where: { id: 102 }, data: { metadata: {} } });
    });

    it("records the failure and keeps the old reference when nothing works", async () => {
        prisma.memories.findUnique
            .mockResolvedValueOnce({ type: "reel", source_url: "https://www.instagram.com/reel/abc/", metadata: { thumbnail_file: "s3:thumbnails/a.jpg" }, thumbnail: null })
            .mockResolvedValueOnce({ metadata: { thumbnail_file: "s3:thumbnails/a.jpg" } });
        openStoredFile.mockRejectedValue(new Error("S3 timeout"));
        safeGet.mockRejectedValue(new Error("403"));
        queueThumbnailBackfill(103);
        await settle();
        expect(safeGet).toHaveBeenCalledWith("https://www.instagram.com/p/abc/media/?size=l", expect.anything());
        expect(prisma.thumbnail.upsert).not.toHaveBeenCalled();
        const meta = prisma.memories.update.mock.calls[0][0].data.metadata;
        expect(meta.thumbnail_file).toBe("s3:thumbnails/a.jpg");
        expect(meta.thumbnail_failed_at).toEqual(expect.any(String));
        expect(deleteStoredFile).not.toHaveBeenCalled();
    });
});

describe("cdnLinkExpiry", () => {
    it("reads Instagram's hex `oe` and TikTok's `x-expires`", () => {
        expect(cdnLinkExpiry("https://scontent.cdninstagram.com/a.jpg?_nc_ht=x&oe=6745A0B1")).toBe(0x6745a0b1 * 1000);
        expect(cdnLinkExpiry("https://p16-sign.tiktokcdn.com/a.jpeg?x-expires=1733000000&x-signature=y")).toBe(1733000000 * 1000);
        expect(cdnLinkExpiry("https://example.com/a.jpg")).toBeNull();
        expect(cdnLinkExpiry("not a url")).toBeNull();
    });
});

describe("instagramMediaUrl", () => {
    it("builds Instagram's image link from a reel or post address", () => {
        expect(instagramMediaUrl("https://www.instagram.com/reel/C8abc_12/?igsh=x")).toBe("https://www.instagram.com/p/C8abc_12/media/?size=l");
        expect(instagramMediaUrl("https://instagram.com/someone/reel/XYZ-1/")).toBe("https://www.instagram.com/p/XYZ-1/media/?size=l");
        expect(instagramMediaUrl("https://www.tiktok.com/@a/video/1")).toBeNull();
    });
});

describe("shouldBackfill", () => {
    it("waits a few hours after a failed attempt", () => {
        expect(shouldBackfill({})).toBe(true);
        expect(shouldBackfill({ thumbnail_failed_at: new Date().toISOString() })).toBe(false);
        expect(shouldBackfill({ thumbnail_failed_at: new Date(Date.now() - 7 * 3_600_000).toISOString() })).toBe(true);
    });
});
