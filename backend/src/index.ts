import { config } from "dotenv";
import { resolve } from "path";
config({ path: resolve(__dirname, "../.env") });

import express, { Express, NextFunction, Request, Response } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import multer from "multer";
import passport from "./config/passport";
import { requestLogger, log } from "./lib/logger";
import { ensureUploadDirs } from "./lib/storage";
import { authRouter } from "./routes/auth";
import { accountRouter } from "./routes/account";
import { contentRouter } from "./routes/content";
import { chatRouter } from "./routes/chat";
import { collectionsRouter } from "./routes/collections";
import { insightsRouter } from "./routes/insights";
import { mcpRouter } from "./routes/mcp";
import { mcpOAuthConsentRouter, mcpOAuthPublicRouter } from "./routes/mcpOAuth";
import { startWorker } from "./worker";

export const app: Express = express();
app.disable("x-powered-by");

/** Settings the API can't run safely without; checked before it starts listening. */
export function configProblems(env = process.env): string[] {
    const problems: string[] = [];
    const secret = env.JWT_TOKEN ?? "";
    if (!secret) problems.push("JWT_TOKEN is not set");
    else if (env.NODE_ENV === "production" && (secret.length < 32 || secret.startsWith("change-me")))
        problems.push("JWT_TOKEN must be a long random string (32+ characters) in production");
    if (!env.DATABASE_URL) problems.push("DATABASE_URL is not set");
    return problems;
}

/** Settings that work but are probably wrong; logged at startup. */
export function configWarnings(env = process.env): string[] {
    const warnings: string[] = [];
    // Render sets RENDER=true. Behind Vercel's /backend proxy plus Render's load balancer the
    // visitor is two proxies away; trusting only one makes every visitor look like Vercel.
    if (env.RENDER && Number(env.TRUST_PROXY ?? 1) < 2)
        warnings.push("TRUST_PROXY should be 2 on Render behind the web app's /backend proxy, or all visitors share one rate limit");
    if (env.NODE_ENV === "production" && !env.S3_BUCKET)
        warnings.push("S3_BUCKET is not set: uploads are kept on local disk, which hosts such as Render wipe on every deploy");
    return warnings;
}

// Number of proxies in front of the API (e.g. 2 for Vercel's /backend proxy + Render's load balancer),
// so rate limiting sees the visitor's IP instead of the proxy's.
app.set("trust proxy", Number(process.env.TRUST_PROXY ?? 1));

const allowedOrigins = (process.env.CLIENT_URL ?? "http://localhost:3000").split(",").map((o) => o.trim());
// The browser extension's pages: Chrome / Edge / Brave / Opera, Firefox, Safari
const EXTENSION_ORIGIN = /^(chrome-extension|moz-extension|safari-web-extension):\/\//;

app.use(requestLogger);
app.use((_req, res, next) => {
    // Files and thumbnails are served through the web app's own address, so never let a browser
    // guess a different content type for them
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
});
// OAuth discovery, registration and tokens for AI assistants: open to any origin (no cookies)
app.use(mcpOAuthPublicRouter);
app.use(cors({
    // Cookies need an explicit origin (not "*"). Requests without an Origin (curl, the
    // browser extension's background worker) are allowed and authenticate with a Bearer token.
    origin: (origin, cb) => cb(null, !origin || allowedOrigins.includes(origin) || EXTENSION_ORIGIN.test(origin)),
    credentials: true,
}));
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));
app.use(passport.initialize());

const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes (was 15 * 60 * 100 = 90 seconds)
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
});
app.use(limiter);

app.get("/health", (req, res) => {
    res.status(200).json({
        status: "ok",
        timestamp: new Date().toISOString(),
    });
});

app.use(authRouter);
app.use(accountRouter);
app.use(contentRouter);
app.use(chatRouter);
app.use(collectionsRouter);
app.use(insightsRouter);
app.use(mcpRouter);
app.use(mcpOAuthConsentRouter);

app.use((req, res) => {
    res.status(404).json({ message: "Not found", success: false });
});

// Errors thrown in async handlers land here (Express 5) — never leak internals to the client
app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
        const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
        return res.status(status).json({ message: err.code === "LIMIT_FILE_SIZE" ? "File is too large (max 25MB)" : err.message, success: false });
    }
    log("error", "unhandled error", { path: req.originalUrl, error: err instanceof Error ? err.stack : String(err) });
    if (res.headersSent) return;
    res.status(500).json({ message: "Internal Server Error", success: false });
});

if (require.main === module) {
    const problems = configProblems();
    if (problems.length) {
        log("error", "refusing to start", { problems });
        process.exit(1);
    }
    for (const warning of configWarnings()) log("warn", "config", { warning });
    const port = Number(process.env.PORT ?? 3001);
    ensureUploadDirs()
        .then(() => {
            app.listen(port, () => log("info", `Server is running on port ${port}`));
            startWorker();
        })
        .catch((error) => {
            log("error", "startup failed", { error: String(error) });
            process.exit(1);
        });
}
