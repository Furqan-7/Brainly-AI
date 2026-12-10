import { describe, expect, it, vi } from "vitest";

vi.mock("../src/worker", () => ({ startWorker: vi.fn(), wakeWorker: vi.fn() }));
const { configProblems } = await import("../src/index");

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
