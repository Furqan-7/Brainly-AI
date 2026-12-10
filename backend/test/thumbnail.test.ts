import { beforeEach, describe, expect, it, vi } from "vitest";

const safeGet = vi.fn();
const persistBuffer = vi.fn();
vi.mock("../src/lib/safeFetch", () => ({ safeGet: (...args: unknown[]) => safeGet(...args) }));
vi.mock("../src/lib/storage", () => ({ persistBuffer: (...args: unknown[]) => persistBuffer(...args), deleteStoredFile: vi.fn() }));
vi.mock("db", () => ({ prisma: {} }));

const { saveThumbnail, cdnLinkExpiry, shouldBackfill } = await import("../src/ingest/thumbnail");

const hex = (ms: number) => Math.floor(ms / 1000).toString(16);

describe("saveThumbnail", () => {
    beforeEach(() => {
        safeGet.mockReset();
        persistBuffer.mockReset().mockResolvedValue("uploads/thumb.jpg");
    });

    it("stores the downloaded image under the thumbnails prefix", async () => {
        safeGet.mockResolvedValue({ headers: { "content-type": "image/jpeg" }, data: new Uint8Array([1, 2, 3]).buffer });
        const link = `https://scontent.cdninstagram.com/v/t51/abc.jpg?oe=${hex(Date.now() + 86_400_000)}`;
        await expect(saveThumbnail(link)).resolves.toBe("uploads/thumb.jpg");
        expect(persistBuffer).toHaveBeenCalledWith(expect.any(Buffer), ".jpg", "image/jpeg", "thumbnails");
    });

    it("skips responses that aren't images", async () => {
        safeGet.mockResolvedValue({ headers: { "content-type": "text/html" }, data: new Uint8Array([60]).buffer });
        await expect(saveThumbnail("https://example.com/login")).resolves.toBeNull();
        expect(persistBuffer).not.toHaveBeenCalled();
    });

    it("returns null when the link has expired or there is none", async () => {
        safeGet.mockRejectedValue(new Error("Request failed with status code 403"));
        await expect(saveThumbnail("https://scontent.cdninstagram.com/expired.jpg")).resolves.toBeNull();
        await expect(saveThumbnail(null)).resolves.toBeNull();
    });

    it("doesn't download a CDN link that has already expired", async () => {
        await expect(saveThumbnail(`https://scontent.cdninstagram.com/abc.jpg?oe=${hex(Date.now() - 60_000)}`)).resolves.toBeNull();
        expect(safeGet).not.toHaveBeenCalled();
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

describe("shouldBackfill", () => {
    it("skips memories that have a copy or failed within the last day", () => {
        expect(shouldBackfill({})).toBe(true);
        expect(shouldBackfill({ thumbnail_file: "uploads/a.jpg" })).toBe(false);
        expect(shouldBackfill({ thumbnail_failed_at: new Date().toISOString() })).toBe(false);
        expect(shouldBackfill({ thumbnail_failed_at: new Date(Date.now() - 2 * 86_400_000).toISOString() })).toBe(true);
    });
});
