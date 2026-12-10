import type { NextConfig } from "next";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dir = dirname(__filename);

// Where the Express API runs. The browser never calls it directly: every request goes to
// /backend/* on this site and is proxied there, so the session cookie is first-party.
// (Cross-site cookies are blocked by Safari and often Chrome, which logged users straight out.)
const BACKEND_URL = (process.env.BACKEND_URL ?? process.env.NEXT_PUBLIC_API ?? "http://localhost:3001").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  turbopack: {
    root: resolve(__dir, ".."),
  },
  allowedDevOrigins: ['10.195.218.238'],
  // Website previews (/api/preview) run headless Chrome. Keep these packages out of the bundle and
  // ship Chromium's compressed binary with that one function.
  serverExternalPackages: ["@sparticuz/chromium", "puppeteer-core"],
  outputFileTracingIncludes: {
    "/api/preview": ["./node_modules/@sparticuz/chromium/bin/**/*"],
  },
  // Basic hardening for every page: no framing by other sites (stops clickjacking; our own PDF
  // viewer is same-origin), no content-type guessing, and only the microphone (voice notes).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      { source: "/backend/:path*", destination: `${BACKEND_URL}/:path*` },
      // RSS feed of a publicly shared collection, next to its page
      { source: "/c/:slug/feed.xml", destination: `${BACKEND_URL}/api/public/collections/:slug/feed.xml` },
    ];
  },
};

export default nextConfig;
