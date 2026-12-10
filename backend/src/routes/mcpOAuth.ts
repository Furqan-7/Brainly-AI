import crypto from "node:crypto";
import express, { Request, Response, Router } from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "db";
import { MiddleWhere } from "../MiddleWhere";
import { AUTH_COOKIE, clientUrl, signToken, useOnce } from "../lib/auth";
import { log } from "../lib/logger";

/**
 * OAuth 2.1 for the MCP server, so Claude, ChatGPT and other assistants can connect with just the
 * address (https://<site>/backend/mcp): they register themselves, send the user to a consent page
 * on the site, and get tokens for /mcp only.
 *
 * - Discovery: protected resource metadata (RFC 9728) and authorization server metadata
 *   (RFC 8414). The web app proxies /.well-known/oauth-* here.
 * - Registration (RFC 7591) is stateless: the client id is a signed record of the client's name
 *   and redirect addresses.
 * - Codes need PKCE (S256), last five minutes and work once.
 * - Only Pro accounts can connect (checked here and on every /mcp request).
 * - Each connection is a Device, so it shows in Settings → Connected devices and can be signed
 *   out there. Access tokens last an hour and only work on /mcp; refresh tokens work once and a
 *   replayed one signs the connection out.
 */

export const MCP_SCOPE = "brainly";
const ACCESS_TTL_SECONDS = 60 * 60;
const CODE_TTL = "5m";
const REFRESH_TTL = "90d";

const secret = () => process.env.JWT_TOKEN as string;

/** Where the site (and the MCP server, through its /backend proxy) is reached */
export function oauthUrls() {
    const site = clientUrl();
    return {
        issuer: site,
        resource: `${site}/backend/mcp`,
        resourceMetadata: `${site}/.well-known/oauth-protected-resource/backend/mcp`,
        authorize: `${site}/oauth/authorize`,
        token: `${site}/backend/oauth/token`,
        register: `${site}/backend/oauth/register`,
    };
}

// ─── Clients ─────────────────────────────────────────────────────────────────

interface Client {
    name: string;
    redirectUris: string[];
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const BLOCKED_SCHEMES = new Set(["javascript:", "data:", "file:", "vbscript:", "blob:", "about:", "ws:", "wss:", "ftp:"]);

/** https anywhere, http only back to this computer, or a desktop app's own scheme (cursor://) */
export function allowedRedirectUri(uri: string): boolean {
    let url: URL;
    try {
        url = new URL(uri);
    } catch {
        return false;
    }
    if (url.hash || uri.length > 500) return false;
    if (url.protocol === "https:") return true;
    if (url.protocol === "http:") return LOOPBACK.has(url.hostname);
    return /^[a-z][a-z0-9+.-]*:$/.test(url.protocol) && !BLOCKED_SCHEMES.has(url.protocol);
}

/** Exact match, except that a loopback address may use any port (RFC 8252) */
function redirectMatches(registered: string[], uri: string): boolean {
    if (registered.includes(uri)) return true;
    try {
        const asked = new URL(uri);
        if (asked.protocol !== "http:" || !LOOPBACK.has(asked.hostname)) return false;
        return registered.some((r) => {
            const reg = new URL(r);
            return reg.protocol === "http:" && reg.hostname === asked.hostname && reg.pathname === asked.pathname && reg.search === asked.search;
        });
    } catch {
        return false;
    }
}

export function readClient(clientId: unknown): Client | null {
    if (typeof clientId !== "string" || !clientId) return null;
    try {
        const decoded = jwt.verify(clientId, secret());
        if (typeof decoded !== "object" || decoded.purpose !== "mcp-client" || !Array.isArray(decoded.r)) return null;
        return { name: String(decoded.n ?? "AI assistant"), redirectUris: decoded.r.map(String) };
    } catch {
        return null;
    }
}

/** A short fingerprint of a client id, for binding codes and refresh tokens to it */
const clientTag = (clientId: string) => crypto.createHash("sha256").update(clientId).digest("base64url").slice(0, 16);

const registerSchema = z.object({
    redirect_uris: z.array(z.string()).min(1).max(5),
    client_name: z.string().trim().max(100).optional(),
});

// ─── Codes and tokens ────────────────────────────────────────────────────────

export interface AuthorizationRequest {
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    codeChallengeMethod: string;
    state?: string;
}

/** Checks an authorization request; returns the client, or what's wrong with it */
export function checkAuthorizationRequest(req: AuthorizationRequest): { client: Client } | { error: string } {
    const client = readClient(req.clientId);
    if (!client) return { error: "This app isn't registered with Brainly. Try connecting again from the app." };
    if (!redirectMatches(client.redirectUris, req.redirectUri)) return { error: "This app asked to return to an address it didn't register." };
    if (req.codeChallengeMethod !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(req.codeChallenge)) {
        return { error: "This app didn't send a valid PKCE challenge." };
    }
    return { client };
}

function signCode(userId: number, req: AuthorizationRequest): string {
    return jwt.sign(
        { purpose: "mcp-code", uid: userId, cid: clientTag(req.clientId), ru: req.redirectUri, cc: req.codeChallenge },
        secret(),
        { expiresIn: CODE_TTL, jwtid: crypto.randomUUID() }
    );
}

function signRefresh(userId: number, deviceId: string, refreshVersion: number, tokenVersion: number, clientId: string): string {
    return jwt.sign(
        { purpose: "mcp-refresh", uid: userId, did: deviceId, rv: refreshVersion, v: tokenVersion, cid: clientTag(clientId) },
        secret(),
        { expiresIn: REFRESH_TTL }
    );
}

const s256 = (verifier: string) => crypto.createHash("sha256").update(verifier).digest("base64url");

function tokenResponse(res: Response, user: { id: number; username: string; tokenVersion: number }, deviceId: string, refreshVersion: number, clientId: string) {
    res.set("Cache-Control", "no-store").set("Pragma", "no-cache");
    return res.status(200).json({
        access_token: signToken(user.id, user.username, { expiresIn: ACCESS_TTL_SECONDS, tokenVersion: user.tokenVersion, deviceId, mcpOnly: true }),
        token_type: "Bearer",
        expires_in: ACCESS_TTL_SECONDS,
        refresh_token: signRefresh(user.id, deviceId, refreshVersion, user.tokenVersion, clientId),
        scope: MCP_SCOPE,
    });
}

const oauthError = (res: Response, status: number, error: string, description: string) =>
    res.status(status).set("Cache-Control", "no-store").json({ error, error_description: description });

/** client_id from the form, or from HTTP Basic auth for clients that use it (any secret is ignored) */
function clientIdOf(req: Request): string {
    if (typeof req.body?.client_id === "string") return req.body.client_id;
    const basic = req.headers.authorization?.match(/^Basic\s+(.+)$/i)?.[1];
    if (!basic) return "";
    const [id] = Buffer.from(basic, "base64").toString().split(":");
    try {
        return decodeURIComponent(id ?? "");
    } catch {
        return "";
    }
}

async function exchangeCode(req: Request, res: Response) {
    const { code, code_verifier, redirect_uri } = req.body ?? {};
    const clientId = clientIdOf(req);
    const client = readClient(clientId);
    if (!client) return oauthError(res, 401, "invalid_client", "Unknown client");

    let claims: jwt.JwtPayload;
    try {
        const decoded = jwt.verify(String(code ?? ""), secret());
        if (typeof decoded !== "object" || decoded.purpose !== "mcp-code") throw new Error("not a code");
        claims = decoded;
    } catch {
        return oauthError(res, 400, "invalid_grant", "The code is invalid or expired");
    }
    if (claims.cid !== clientTag(clientId) || claims.ru !== redirect_uri) {
        return oauthError(res, 400, "invalid_grant", "The code was issued to a different client or redirect address");
    }
    if (typeof code_verifier !== "string" || s256(code_verifier) !== claims.cc) {
        return oauthError(res, 400, "invalid_grant", "PKCE verification failed");
    }
    if (!useOnce(claims.jti, claims.exp)) return oauthError(res, 400, "invalid_grant", "The code was already used");

    const user = await prisma.user.findUnique({ where: { id: Number(claims.uid) }, select: { id: true, username: true, tokenVersion: true } });
    if (!user) return oauthError(res, 400, "invalid_grant", "The account no longer exists");
    const device = await prisma.device.create({
        data: { id: crypto.randomUUID(), userId: user.id, name: `${client.name.slice(0, 60)} (AI assistant)` },
    });
    log("info", "mcp oauth connected", { userId: user.id, client: client.name });
    return tokenResponse(res, user, device.id, 0, clientId);
}

async function refresh(req: Request, res: Response) {
    const clientId = clientIdOf(req);
    let claims: jwt.JwtPayload;
    try {
        const decoded = jwt.verify(String(req.body?.refresh_token ?? ""), secret());
        if (typeof decoded !== "object" || decoded.purpose !== "mcp-refresh") throw new Error("not a refresh token");
        claims = decoded;
    } catch {
        return oauthError(res, 400, "invalid_grant", "The refresh token is invalid or expired");
    }
    if (!readClient(clientId) || claims.cid !== clientTag(clientId)) {
        return oauthError(res, 400, "invalid_grant", "The refresh token was issued to a different client");
    }

    const userId = Number(claims.uid);
    const deviceId = String(claims.did);
    const rv = Number(claims.rv);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true, tokenVersion: true } });
    if (!user || user.tokenVersion !== claims.v) return oauthError(res, 400, "invalid_grant", "Signed out. Connect again.");

    // Works once: moving refreshVersion on only succeeds for the newest refresh token
    const { count } = await prisma.device.updateMany({ where: { id: deviceId, userId, refreshVersion: rv }, data: { refreshVersion: rv + 1, lastUsedAt: new Date() } });
    if (!count) {
        // An old refresh token came back: someone may have a copy, so end this connection
        const { count: removed } = await prisma.device.deleteMany({ where: { id: deviceId, userId } });
        if (removed) log("warn", "mcp refresh token reused; connection signed out", { userId, deviceId });
        return oauthError(res, 400, "invalid_grant", "This connection was signed out. Connect again.");
    }
    return tokenResponse(res, user, deviceId, rv + 1, clientId);
}

// ─── Public endpoints (any origin, no cookies) ───────────────────────────────

/** Discovery, registration and tokens: called by AI assistants, mounted before the app's CORS rules. */
export const mcpOAuthPublicRouter: Router = Router();

const anyOrigin = cors({ origin: "*", methods: ["GET", "POST", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization", "MCP-Protocol-Version"] });
const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });
const tokenLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false });
const forms = [express.urlencoded({ extended: false, limit: "20kb" }), express.json({ limit: "20kb" })];

function protectedResourceMetadata(_req: Request, res: Response) {
    const urls = oauthUrls();
    res.set("Cache-Control", "public, max-age=3600").json({
        resource: urls.resource,
        authorization_servers: [urls.issuer],
        scopes_supported: [MCP_SCOPE],
        bearer_methods_supported: ["header"],
        resource_name: "Brainly",
    });
}

function authorizationServerMetadata(_req: Request, res: Response) {
    const urls = oauthUrls();
    res.set("Cache-Control", "public, max-age=3600").json({
        issuer: urls.issuer,
        authorization_endpoint: urls.authorize,
        token_endpoint: urls.token,
        registration_endpoint: urls.register,
        scopes_supported: [MCP_SCOPE],
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        token_endpoint_auth_methods_supported: ["none"],
        code_challenge_methods_supported: ["S256"],
    });
}

mcpOAuthPublicRouter.options(["/.well-known/{*rest}", "/oauth/{*rest}"], anyOrigin);
mcpOAuthPublicRouter.get("/.well-known/oauth-protected-resource{/*rest}", anyOrigin, protectedResourceMetadata);
mcpOAuthPublicRouter.get("/.well-known/oauth-authorization-server{/*rest}", anyOrigin, authorizationServerMetadata);

mcpOAuthPublicRouter.post("/oauth/register", anyOrigin, registerLimiter, ...forms, (req, res) => {
    const parsed = registerSchema.safeParse(req.body ?? {});
    if (!parsed.success) return oauthError(res, 400, "invalid_client_metadata", "Send redirect_uris (1 to 5 addresses)");
    const bad = parsed.data.redirect_uris.find((uri) => !allowedRedirectUri(uri));
    if (bad) return oauthError(res, 400, "invalid_redirect_uri", `Redirect address not allowed: ${bad.slice(0, 100)}`);
    const name = parsed.data.client_name || "AI assistant";
    const clientId = jwt.sign({ purpose: "mcp-client", n: name, r: parsed.data.redirect_uris }, secret());
    return res.status(201).set("Cache-Control", "no-store").json({
        client_id: clientId,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: name,
        redirect_uris: parsed.data.redirect_uris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        scope: MCP_SCOPE,
    });
});

mcpOAuthPublicRouter.post("/oauth/token", anyOrigin, tokenLimiter, ...forms, async (req, res) => {
    const grant = req.body?.grant_type;
    if (grant === "authorization_code") return exchangeCode(req, res);
    if (grant === "refresh_token") return refresh(req, res);
    return oauthError(res, 400, "unsupported_grant_type", "Use authorization_code or refresh_token");
});

// ─── Consent (the site's /oauth/authorize page) ──────────────────────────────

/** Used by the consent page, signed in with the site cookie. */
export const mcpOAuthConsentRouter: Router = Router();

const authorizationSchema = z.object({
    client_id: z.string().max(4000),
    redirect_uri: z.string().max(500),
    code_challenge: z.string().max(200).default(""),
    code_challenge_method: z.string().max(10).default(""),
    state: z.string().max(1000).optional(),
});

const toRequest = (data: z.infer<typeof authorizationSchema>): AuthorizationRequest => ({
    clientId: data.client_id,
    redirectUri: data.redirect_uri,
    codeChallenge: data.code_challenge,
    codeChallengeMethod: data.code_challenge_method,
    state: data.state,
});

/** What the consent page shows: the app's name and where it will send the user back to */
mcpOAuthConsentRouter.get("/api/oauth/client", (req, res) => {
    const parsed = authorizationSchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ success: false, message: "This connection link is incomplete. Try connecting again from the app." });
    const checked = checkAuthorizationRequest(toRequest(parsed.data));
    if ("error" in checked) return res.status(400).json({ success: false, message: checked.error });
    const redirect = new URL(parsed.data.redirect_uri);
    return res.status(200).json({
        success: true,
        name: checked.client.name,
        redirectHost: redirect.protocol === "http:" || redirect.protocol === "https:" ? redirect.host : redirect.protocol.replace(/:$/, ""),
    });
});

/**
 * "Allow": returns the address to send the browser to, with a one-time code. Only the site's own
 * session cookie can approve, never a token (an extension or another assistant can't grant access).
 */
mcpOAuthConsentRouter.post(
    "/api/oauth/approve",
    (req, res, next) => {
        if (req.headers.authorization || !req.cookies?.[AUTH_COOKIE]) return res.status(401).json({ success: false, message: "Sign in to Brainly first" });
        return next();
    },
    MiddleWhere,
    async (req, res) => {
        // Connecting AI assistants is part of Pro
        const user = await prisma.user.findUnique({ where: { id: res.locals.userId }, select: { isPremium: true } });
        if (!user?.isPremium) {
            return res.status(403).json({ success: false, upgrade: true, message: "Connecting AI assistants is part of Pro." });
        }
        const parsed = authorizationSchema.safeParse(req.body ?? {});
        if (!parsed.success) return res.status(400).json({ success: false, message: "This connection link is incomplete" });
        const request = toRequest(parsed.data);
        const checked = checkAuthorizationRequest(request);
        if ("error" in checked) return res.status(400).json({ success: false, message: checked.error });
        const redirect = new URL(request.redirectUri);
        redirect.searchParams.set("code", signCode(res.locals.userId, request));
        if (request.state !== undefined) redirect.searchParams.set("state", request.state);
        redirect.searchParams.set("iss", oauthUrls().issuer);
        return res.status(200).json({ success: true, redirect: redirect.toString() });
    }
);
