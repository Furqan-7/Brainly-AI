/**
 * MCP OAuth end to end, against a real Postgres (skipped unless TEST_DATABASE_URL is set).
 * The MCP SDK's own client does the discovery, registration, PKCE and token exchange, the way
 * Claude Code and other assistants do. A small proxy stands in for the web app, which serves
 * the API under /backend and passes /.well-known/oauth-* through to it.
 */
import crypto from "node:crypto";
import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { allowedRedirectUri } from "../src/routes/mcpOAuth";

const TEST_DB = process.env.TEST_DATABASE_URL;
if (TEST_DB) process.env.DATABASE_URL = TEST_DB;

vi.mock("../src/lib/mailer", () => ({
    emailProvider: () => null,
    sendEmail: async () => undefined,
    sendEmailLater: () => undefined,
}));

describe("allowedRedirectUri", () => {
    it("allows https, loopback http and app schemes only", () => {
        expect(allowedRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
        expect(allowedRedirectUri("https://chatgpt.com/connector_platform_oauth_redirect")).toBe(true);
        expect(allowedRedirectUri("http://localhost:6274/oauth/callback")).toBe(true);
        expect(allowedRedirectUri("http://127.0.0.1:33418/callback")).toBe(true);
        expect(allowedRedirectUri("cursor://anysphere.cursor-retrieval/oauth/callback")).toBe(true);
        expect(allowedRedirectUri("http://evil.example/callback")).toBe(false);
        expect(allowedRedirectUri("javascript:alert(1)")).toBe(false);
        expect(allowedRedirectUri("data:text/html,hi")).toBe(false);
        expect(allowedRedirectUri("https://claude.ai/cb#frag")).toBe(false);
        expect(allowedRedirectUri("not a url")).toBe(false);
    });
});

describe.skipIf(!TEST_DB)("MCP OAuth (real Postgres)", () => {
    let api: Server;
    let site: Server;
    let apiBase: string;
    let siteBase: string;
    let cookie: string;

    beforeAll(async () => {
        const { app } = await import("../src/index");
        api = app.listen(0);
        apiBase = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
        // The web app: /backend/* and /.well-known/oauth-* go to the API
        site = http.createServer((req, res) => {
            const path = req.url!.startsWith("/backend/") ? req.url!.slice("/backend".length) : req.url!;
            if (!req.url!.startsWith("/backend/") && !req.url!.startsWith("/.well-known/oauth-")) {
                res.writeHead(404).end();
                return;
            }
            const upstream = http.request(`${apiBase}${path}`, { method: req.method, headers: req.headers }, (up) => {
                res.writeHead(up.statusCode!, up.headers);
                up.pipe(res);
            });
            req.pipe(upstream);
        });
        site.listen(0);
        siteBase = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
        process.env.CLIENT_URL = siteBase;

        const signup = await fetch(`${siteBase}/backend/signup`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Origin: siteBase },
            body: JSON.stringify({ username: "assistant-user", email: `oauth-${Date.now()}@example.com`, password: "secret12" }),
        });
        expect(signup.status).toBe(200);
        cookie = `brainly_token=${signup.headers.get("set-cookie")!.match(/brainly_token=([^;]*)/)![1]}`;
    });

    /** Connecting assistants is part of Pro */
    async function setPro(isPremium: boolean) {
        const { prisma } = await import("db");
        const me = await (await fetch(`${siteBase}/backend/api/me`, { headers: { Cookie: cookie } })).json();
        await prisma.user.update({ where: { id: me.user.id }, data: { isPremium } });
    }

    afterAll(() => {
        site?.close();
        api?.close();
    });

    /** The consent page's "Allow": returns the redirect address with the code */
    async function approve(authorizationUrl: URL, headers: Record<string, string> = { Cookie: cookie }) {
        const p = authorizationUrl.searchParams;
        const body = {
            client_id: p.get("client_id"),
            redirect_uri: p.get("redirect_uri"),
            code_challenge: p.get("code_challenge"),
            code_challenge_method: p.get("code_challenge_method"),
            state: p.get("state") ?? undefined,
        };
        return fetch(`${siteBase}/backend/api/oauth/approve`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Origin: siteBase, ...headers },
            body: JSON.stringify(body),
        });
    }

    it("only lets Pro accounts connect", async () => {
        await setPro(false);
        const reg = await (await fetch(`${siteBase}/backend/oauth/register`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ client_name: "Free try", redirect_uris: ["https://app.example/cb"] }),
        })).json();
        const url = new URL(`${siteBase}/oauth/authorize`);
        url.search = new URLSearchParams({ client_id: reg.client_id, redirect_uri: "https://app.example/cb", code_challenge: "a".repeat(43), code_challenge_method: "S256" }).toString();
        const refused = await approve(url);
        expect(refused.status).toBe(403);
        expect(await refused.json()).toMatchObject({ upgrade: true });
    });

    it("lets an MCP client sign in with OAuth and use the tools", async () => {
        await setPro(true);
        const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
        const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
        const { UnauthorizedError } = await import("@modelcontextprotocol/sdk/client/auth.js");

        const redirectUrl = "http://localhost:43210/callback";
        const stored: Record<string, any> = {};
        let authorizationUrl: URL | undefined;
        const provider = {
            get redirectUrl() {
                return redirectUrl;
            },
            get clientMetadata() {
                return { client_name: "Brainly test", redirect_uris: [redirectUrl], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
            },
            state: () => "state-123",
            clientInformation: () => stored.client,
            saveClientInformation: (info: any) => void (stored.client = info),
            tokens: () => stored.tokens,
            saveTokens: (tokens: any) => void (stored.tokens = tokens),
            redirectToAuthorization: (url: URL) => void (authorizationUrl = url),
            saveCodeVerifier: (v: string) => void (stored.verifier = v),
            codeVerifier: () => stored.verifier,
        };

        const mcpUrl = new URL(`${siteBase}/backend/mcp`);
        const first = new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider as any });
        await expect(new Client({ name: "t", version: "1" }).connect(first)).rejects.toBeInstanceOf(UnauthorizedError);

        // Sent to the site's consent page with PKCE
        expect(authorizationUrl!.origin + authorizationUrl!.pathname).toBe(`${siteBase}/oauth/authorize`);
        expect(authorizationUrl!.searchParams.get("code_challenge_method")).toBe("S256");
        const info = await (await fetch(`${siteBase}/backend/api/oauth/client?${authorizationUrl!.searchParams}`)).json();
        expect(info).toMatchObject({ name: "Brainly test", redirectHost: "localhost:43210" });

        // Only the site's cookie can approve, never a token
        expect((await approve(authorizationUrl!, { Authorization: "Bearer whatever" })).status).toBe(401);
        const approved = await (await approve(authorizationUrl!)).json();
        const back = new URL(approved.redirect);
        expect(back.origin + back.pathname).toBe(redirectUrl);
        expect(back.searchParams.get("state")).toBe("state-123");
        await first.finishAuth(back.searchParams.get("code")!);

        const client = new Client({ name: "t", version: "1" });
        await client.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider: provider as any }));
        const { tools } = await client.listTools();
        expect(tools.map((t) => t.name)).toContain("search_memories");
        await client.close();

        // The access token reaches /mcp and nothing else
        const access = stored.tokens.access_token;
        expect((await fetch(`${siteBase}/backend/api/me`, { headers: { Authorization: `Bearer ${access}` } })).status).toBe(401);

        // The connection is a device the user can see (and sign out)
        const { devices } = await (await fetch(`${siteBase}/backend/api/devices`, { headers: { Cookie: cookie } })).json();
        expect(devices.map((d: any) => d.name)).toContain("Brainly test (AI assistant)");

        // Refresh tokens work once; replaying an old one ends the connection
        const refresh = (token: string) =>
            fetch(`${siteBase}/backend/oauth/token`, {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: token, client_id: stored.client.client_id }),
            });
        const oldRefresh = stored.tokens.refresh_token;
        const renewed = await refresh(oldRefresh);
        expect(renewed.status).toBe(200);
        const next = await renewed.json();
        expect(next.refresh_token).not.toBe(oldRefresh);
        const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } };
        const mcp = (token: string) =>
            fetch(`${siteBase}/backend/mcp`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}` },
                body: JSON.stringify(init),
            });
        expect((await mcp(next.access_token)).status).toBe(200);

        const replay = await refresh(oldRefresh);
        expect(replay.status).toBe(400);
        expect((await replay.json()).error).toBe("invalid_grant");
        const revoked = await mcp(next.access_token);
        expect(revoked.status).toBe(401);
        expect(revoked.headers.get("www-authenticate")).toContain("resource_metadata=");
        expect((await refresh(next.refresh_token)).status).toBe(400);

        // Back on Free: a still-valid connection is refused with the upgrade message
        const again = await (await approve(authorizationUrl!)).json();
        const code = new URL(again.redirect).searchParams.get("code")!;
        const fresh = await (await fetch(`${siteBase}/backend/oauth/token`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: stored.verifier, redirect_uri: redirectUrl, client_id: stored.client.client_id }),
        })).json();
        await setPro(false);
        const downgraded = await mcp(fresh.access_token);
        expect(downgraded.status).toBe(403);
        expect((await downgraded.json()).error.message).toMatch(/part of Pro/);
        await setPro(true);
    });

    it("rejects reused codes, wrong verifiers and bad redirect addresses", async () => {
        const reg = await fetch(`${siteBase}/backend/oauth/register`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ client_name: "Manual", redirect_uris: ["https://app.example/cb"] }),
        });
        expect(reg.status).toBe(201);
        const { client_id } = await reg.json();

        expect(
            (await fetch(`${siteBase}/backend/oauth/register`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ redirect_uris: ["javascript:alert(1)"] }),
            })).status
        ).toBe(400);

        const verifier = crypto.randomBytes(32).toString("base64url");
        const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
        const url = new URL(`${siteBase}/oauth/authorize`);
        url.search = new URLSearchParams({ client_id, redirect_uri: "https://app.example/cb", code_challenge: challenge, code_challenge_method: "S256", response_type: "code" }).toString();

        // A redirect address the client never registered
        const wrong = new URL(url);
        wrong.searchParams.set("redirect_uri", "https://evil.example/cb");
        expect((await approve(wrong)).status).toBe(400);

        const exchange = async (verifierToSend: string) => {
            const code = new URL((await (await approve(url)).json()).redirect).searchParams.get("code")!;
            const res = await fetch(`${siteBase}/backend/oauth/token`, {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifierToSend, redirect_uri: "https://app.example/cb", client_id }),
            });
            return { code, res };
        };

        expect((await (await exchange("wrong-verifier-wrong-verifier-wrong-verifier")).res.json()).error).toBe("invalid_grant");
        const ok = await exchange(verifier);
        expect(ok.res.status).toBe(200);
        const reused = await fetch(`${siteBase}/backend/oauth/token`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ grant_type: "authorization_code", code: ok.code, code_verifier: verifier, redirect_uri: "https://app.example/cb", client_id }),
        });
        expect(reused.status).toBe(400);
        expect((await reused.json()).error_description).toMatch(/already used/);

        // Metadata, readable from any origin
        const meta = await fetch(`${siteBase}/.well-known/oauth-authorization-server`, { headers: { Origin: "https://claude.ai" } });
        expect(meta.headers.get("access-control-allow-origin")).toBe("*");
        expect(await meta.json()).toMatchObject({ issuer: siteBase, token_endpoint: `${siteBase}/backend/oauth/token`, code_challenge_methods_supported: ["S256"] });
        expect(await (await fetch(`${siteBase}/.well-known/oauth-protected-resource/backend/mcp`)).json()).toMatchObject({
            resource: `${siteBase}/backend/mcp`,
            authorization_servers: [siteBase],
        });
    });
});
