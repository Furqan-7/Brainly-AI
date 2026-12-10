import { describe, expect, it, vi } from "vitest";

const calls: string[][] = [];
vi.mock("node:child_process", () => ({
    execFile: (_cmd: string, args: string[], ...rest: unknown[]) => {
        calls.push(args);
        const cb = rest.find((r) => typeof r === "function") as (err: Error | null, out?: { stdout: string; stderr: string }) => void;
        // "--version" answers; real downloads are refused so nothing runs
        if (args[0] === "--version") cb(null, { stdout: "2026.12.06", stderr: "" });
        else cb(null, { stdout: "61\n", stderr: "" });
    },
}));
vi.mock("../src/lib/safeFetch", () => ({ assertPublicUrl: async () => undefined, safeGet: vi.fn() }));
vi.mock("../src/lib/llm", () => ({ groq: {}, WHISPER_MODEL: "x" }));

const { videoDuration, YTDLP_SAFE_ARGS } = await import("../src/ingest/transcribe");

describe("yt-dlp", () => {
    it("never uses the generic extractor, which would fetch any page and follow its redirects", async () => {
        expect(YTDLP_SAFE_ARGS).toEqual(["--ignore-config", "--ies", "default,-generic"]);
        await expect(videoDuration("https://www.youtube.com/watch?v=aircAruvnKk")).resolves.toBe(61);
        const call = calls.find((args) => args.includes("--print"))!;
        expect(call.slice(0, 3)).toEqual(YTDLP_SAFE_ARGS);
        expect(call.at(-2)).toBe("--");
    });
});
