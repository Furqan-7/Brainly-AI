import type { MetadataRoute } from "next";
import { SITE_URL } from "./lib/site";

/** Search engines may index the public pages; the signed-in app and the API proxy are private. */
export default function robots(): MetadataRoute.Robots {
    return {
        rules: {
            userAgent: "*",
            allow: "/",
            disallow: ["/backend/", "/api/", "/chat", "/library", "/collections", "/graph", "/settings", "/plans", "/duplicates", "/extension", "/share", "/auth/reset", "/auth/verify"],
        },
        sitemap: `${SITE_URL}/sitemap.xml`,
    };
}
