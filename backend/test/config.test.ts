import { describe, expect, it, vi } from "vitest";

vi.mock("../src/worker", () => ({ startWorker: vi.fn(), wakeWorker: vi.fn() }));
const { configProblems, configWarnings } = await import("../src/index");

describe("configProblems", () => {
    it("refuses to run production without a strong JWT secret or a database", () => {
        expect(configProblems({ NODE_ENV: "production", DATABASE_URL: "postgres://x" })).toEqual(["JWT_TOKEN is not set"]);
        expect(configProblems({ NODE_ENV: "production", DATABASE_URL: "postgres://x", JWT_TOKEN: "short" })[0]).toMatch(/32\+ characters/);
        expect(configProblems({ NODE_ENV: "production", DATABASE_URL: "postgres://x", JWT_TOKEN: "change-me-to-a-long-random-string-please" })[0]).toMatch(/long random/);
        expect(configProblems({ NODE_ENV: "production", JWT_TOKEN: "x".repeat(40) })).toEqual(["DATABASE_URL is not set"]);
        expect(configProblems({ NODE_ENV: "production", DATABASE_URL: "postgres://x", JWT_TOKEN: "k3".repeat(20) })).toEqual([]);
    });

    it("allows a short secret while developing", () => {
        expect(configProblems({ DATABASE_URL: "postgres://x", JWT_TOKEN: "dev" })).toEqual([]);
    });
});

describe("configWarnings", () => {
    it("warns about a TRUST_PROXY too low for Render and uploads on local disk", () => {
        expect(configWarnings({ RENDER: "true" })[0]).toMatch(/TRUST_PROXY should be 2/);
        expect(configWarnings({ RENDER: "true", TRUST_PROXY: "1" })[0]).toMatch(/TRUST_PROXY/);
        expect(configWarnings({ RENDER: "true", TRUST_PROXY: "2" })).toEqual([]);
        expect(configWarnings({ NODE_ENV: "production", TRUST_PROXY: "2", RENDER: "true" })[0]).toMatch(/S3_BUCKET/);
        expect(configWarnings({})).toEqual([]);
    });
});
