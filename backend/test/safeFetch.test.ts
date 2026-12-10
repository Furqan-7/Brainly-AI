import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import os from "node:os";
import type { AddressInfo } from "node:net";
import { assertSafeUrlShape, checkRedirect, isBlockedAddress, safeGet, UnsafeUrlError } from "../src/lib/safeFetch";

describe("SSRF protection", () => {
    it.each(["127.0.0.1", "10.1.2.3", "172.16.5.4", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::a9fe:a9fe", "::7f00:1"])(
        "blocks %s",
        (ip) => expect(isBlockedAddress(ip)).toBe(true)
    );

    it.each(["8.8.8.8", "142.250.72.14", "2606:4700:4700::1111"])("allows %s", (ip) => {
        expect(isBlockedAddress(ip)).toBe(false);
    });

    it("rejects non-http schemes, credentials and literal private IPs", () => {
        expect(() => assertSafeUrlShape("file:///etc/passwd")).toThrow(UnsafeUrlError);
        expect(() => assertSafeUrlShape("ftp://example.com")).toThrow(UnsafeUrlError);
        expect(() => assertSafeUrlShape("http://user:pass@example.com")).toThrow(UnsafeUrlError);
        expect(() => assertSafeUrlShape("http://169.254.169.254/latest/meta-data")).toThrow(UnsafeUrlError);
        expect(() => assertSafeUrlShape("http://[::1]:3001/")).toThrow(UnsafeUrlError);
        expect(() => assertSafeUrlShape("not a url")).toThrow(UnsafeUrlError);
    });

    it("accepts normal public URLs", () => {
        expect(assertSafeUrlShape("https://example.com/a?b=c").hostname).toBe("example.com");
    });
});

describe("redirects", () => {
    it("refuses redirects to private IP addresses and other schemes", () => {
        expect(() => checkRedirect({ protocol: "http:", hostname: "127.0.0.1" })).toThrow(UnsafeUrlError);
        expect(() => checkRedirect({ protocol: "http:", hostname: "[::ffff:a9fe:a9fe]" })).toThrow(UnsafeUrlError);
        expect(() => checkRedirect({ protocol: "file:", hostname: "" })).toThrow(UnsafeUrlError);
        expect(() => checkRedirect({ protocol: "https:", hostname: "example.com" })).not.toThrow();
    });

    // A public first hop that redirects to a private server. Node connects to IP addresses without a
    // DNS lookup, so only the redirect check stops this. Runs where the machine has a public-looking address.
    const firstHop = Object.values(os.networkInterfaces()).flat()
        .find((a) => a && a.family === "IPv4" && !a.internal && !isBlockedAddress(a.address))?.address;
    let secret: http.Server;
    let redirector: http.Server;
    let redirectorUrl = "";

    beforeAll(async () => {
        if (!firstHop) return;
        secret = http.createServer((_req, res) => res.end("SECRET")).listen(0, "127.0.0.1");
        await new Promise((r) => secret.once("listening", r));
        const target = `http://127.0.0.1:${(secret.address() as AddressInfo).port}/`;
        redirector = http.createServer((_req, res) => res.writeHead(302, { Location: target }).end()).listen(0, firstHop);
        await new Promise((r) => redirector.once("listening", r));
        redirectorUrl = `http://${firstHop}:${(redirector.address() as AddressInfo).port}/`;
    });
    afterAll(() => {
        secret?.close();
        redirector?.close();
    });

    it.skipIf(!firstHop)("doesn't follow a public page's redirect to localhost", async () => {
        await expect(safeGet(redirectorUrl, { proxy: false })).rejects.toThrow(/not allowed/);
    });
});
