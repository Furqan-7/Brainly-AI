import { beforeEach, describe, expect, it, vi } from "vitest";

const safeGet = vi.fn();
vi.mock("../src/lib/safeFetch", () => ({ safeGet: (...args: unknown[]) => safeGet(...args) }));
vi.mock("../src/ingest/reel", () => ({
    fetchReelPage: async () => ({ caption: "5 projects that got me hired\nmore text", author: "code.daily", thumbnail: "https://scontent.cdninstagram.com/a.jpg", videoUrl: null }),
}));
vi.mock("../src/ingest/tiktok", () => ({ fetchTikTokOembed: async () => ({ caption: "", author: "", thumbnail: null }) }));
vi.mock("../src/ingest/youtube", () => ({ youtubeThumbnail: (u: string) => (u.includes("v=") ? "https://img.youtube.com/vi/x/hqdefault.jpg" : null) }));

const { previewLink } = await import("../src/ingest/linkPreview");

describe("previewLink", () => {
    beforeEach(() => {
        safeGet.mockReset();
    });

    it("reads a web page's Open Graph tags", async () => {
        safeGet.mockResolvedValue({
            headers: { "content-type": "text/html; charset=utf-8" },
            data: `<html><head><title>Fallback</title>
                <meta property="og:title" content="vercel/next.js: The React Framework">
                <meta property="og:site_name" content="GitHub">
                <meta property="og:image" content="/social.png">
                <meta name="description" content="The React framework for the web.">
            </head></html>`,
        });
        const p = await previewLink("https://github.com/vercel/next.js", "url");
        expect(p).toMatchObject({
            type: "url",
            title: "vercel/next.js: The React Framework",
            siteName: "GitHub",
            description: "The React framework for the web.",
            image: "https://github.com/social.png",
        });
    });

    it("inlines a reel's thumbnail, since Instagram's CDN can't be shown on other sites", async () => {
        safeGet.mockResolvedValue({ headers: { "content-type": "image/jpeg" }, data: new Uint8Array([1, 2, 3]).buffer });
        const p = await previewLink("https://www.instagram.com/reel/abc/", "reel");
        expect(p.title).toBe("5 projects that got me hired");
        expect(p.author).toBe("code.daily");
        expect(p.image).toBe("data:image/jpeg;base64,AQID");
    });

    it("still answers with the type when the site can't be reached", async () => {
        safeGet.mockImplementation(async () => {
            throw new Error("ENOTFOUND");
        });
        const p = await previewLink("https://unreachable.example/page", "url");
        expect(p).toMatchObject({ type: "url", title: null, image: null });
        const yt = await previewLink("https://www.youtube.com/watch?v=x", "youtube");
        expect(yt).toMatchObject({ type: "youtube", siteName: "YouTube", image: "https://img.youtube.com/vi/x/hqdefault.jpg" });
    });
});
