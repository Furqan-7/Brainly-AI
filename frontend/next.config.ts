import type { NextConfig } from "next";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dir = dirname(__filename);

// Where the Express API runs. The browser never calls it directly: every request goes to
// /backend/* on this site and is proxied there, so the session cookie is first-party.
// (Cross-site cookies are blocked by Safari and often Chrome, which logged users straight out.)
const BACKEND_URL = (process.env.BACKEND_URL ?? process.env.NEXT_PUBLIC_API ?? "http://localhost:3001").replace(/\/+$/, "");

const isDev = process.env.NODE_ENV !== "production";

// What the app's pages may load. Scripts, styles and data only come from this site; the only
// outside frames are the YouTube / Instagram / TikTok players in the chat source viewer; images
// can come from any https site because saved links show their own preview pictures.
// 'unsafe-inline' scripts are needed by Next's inline page data (a nonce would turn off static
// pages); dev mode also needs eval and a websocket for hot reload.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://www.instagram.com https://www.tiktok.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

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
      {
        // The full policy goes on pages only. Files from the API (/backend: PDFs, audio,
        // thumbnails) and /api routes keep just the framing rule above, so Chrome's PDF viewer
        // still opens saved PDFs.
        source: "/((?!backend/|api/).*)",
        headers: [{ key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY }],
      },
    ];
  },
  async rewrites() {
    return [
      { source: "/backend/:path*", destination: `${BACKEND_URL}/:path*` },
      // OAuth discovery for AI assistants connecting to the MCP server (/backend/mcp)
      { source: "/.well-known/oauth-protected-resource/:path*", destination: `${BACKEND_URL}/.well-known/oauth-protected-resource/:path*` },
      { source: "/.well-known/oauth-authorization-server/:path*", destination: `${BACKEND_URL}/.well-known/oauth-authorization-server/:path*` },
      // RSS feed of a publicly shared collection, next to its page
      { source: "/c/:slug/feed.xml", destination: `${BACKEND_URL}/api/public/collections/:slug/feed.xml` },
    ];
  },
};

export default nextConfig;
