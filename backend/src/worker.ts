import { prisma } from "db";
import { processMemory } from "./processMemory";
import { log } from "./lib/logger";

/**
 * A small Postgres-backed job queue: memories with status "pending" are the jobs.
 * No Redis needed — `FOR UPDATE SKIP LOCKED` lets several server instances share the queue
 * safely, and failed jobs are retried with exponential backoff before being marked "failed".
 *
 * The worker does not poll the database every few seconds: that kept a serverless database
 * (Neon) awake around the clock, used up its free compute hours and took the whole API down.
 * Instead it runs when a memory is saved (wakeWorker), when a retry falls due, and once an
 * hour as a safety net, so the database can go to sleep while nobody is using Brainly.
 */

export const MAX_ATTEMPTS = 3;
const CONCURRENCY = Number(process.env.WORKER_CONCURRENCY ?? 2);
/** Safety-net check while idle: jobs queued by another server instance, stuck jobs. */
const IDLE_POLL_MS = Number(process.env.WORKER_IDLE_POLL_MS ?? 60 * 60_000);
/** After a database error, try again this much later instead of hammering it. */
const ERROR_RETRY_MS = 60_000;
const STALE_MINUTES = 10;

let running = 0;
let started = false;
let timer: NodeJS.Timeout | null = null;

/** Runs the next check in `ms`, replacing whichever was scheduled. */
function scheduleTick(ms: number) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
        timer = null;
        void tick();
    }, Math.max(0, ms));
}

/** Nothing to claim right now: sleep until the next retry is due, or the safety-net check. */
async function scheduleIdle() {
    try {
        const rows = await prisma.$queryRaw<{ ms: number | null }[]>`
            SELECT (EXTRACT(EPOCH FROM MIN("nextAttemptAt") - now()) * 1000)::float8 AS ms
            FROM "Memories"
            WHERE status = 'pending' AND "nextAttemptAt" > now()
        `;
        const due = rows[0]?.ms;
        scheduleTick(due == null ? IDLE_POLL_MS : Math.min(Number(due) + 1000, IDLE_POLL_MS));
    } catch (error) {
        log("error", "worker schedule failed", { error: String(error) });
        scheduleTick(ERROR_RETRY_MS);
    }
}

export function backoffMs(attempts: number): number {
    return 30_000 * 2 ** Math.max(0, attempts - 1); // 30s, 60s, 120s…
}

export async function claimJob(): Promise<any | null> {
    const rows = await prisma.$queryRaw<any[]>`
        UPDATE "Memories"
        SET status = 'processing', attempts = attempts + 1, "updatedAt" = now()
        WHERE id = (
            SELECT id FROM "Memories"
            WHERE status = 'pending' AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= now())
            -- A big import (hundreds of bookmarks) waits behind everyday saves instead of holding them up
            ORDER BY (metadata->>'bulk') IS NOT NULL, id
            LIMIT 1
            FOR UPDATE SKIP LOCKED
        )
        RETURNING *
    `;
    return rows[0] ?? null;
}

async function runJob(memory: any) {
    const start = Date.now();
    try {
        await processMemory(memory);
        log("info", "memory processed", { memoryId: memory.id, type: memory.type, ms: Date.now() - start });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const giveUp = memory.attempts >= MAX_ATTEMPTS;
        log(giveUp ? "error" : "warn", "memory processing failed", { memoryId: memory.id, attempt: memory.attempts, error: message });
        await prisma.memories.update({
            where: { id: memory.id },
            data: giveUp
                ? { status: "failed", error: message.slice(0, 500), nextAttemptAt: null }
                : { status: "pending", error: message.slice(0, 500), nextAttemptAt: new Date(Date.now() + backoffMs(memory.attempts)) },
        });
    }
}

async function tick() {
    while (running < CONCURRENCY) {
        let job: any;
        try {
            job = await claimJob();
        } catch (error) {
            log("error", "worker poll failed", { error: String(error) });
            scheduleTick(ERROR_RETRY_MS);
            return;
        }
        if (!job) {
            await scheduleIdle();
            return;
        }
        running++;
        runJob(job).finally(() => {
            running--;
            // Pick up the next job right away instead of waiting for the poll
            void tick();
        });
    }
}

/** Jobs left "processing" by a crashed or restarted server go back into the queue. */
async function recoverStaleJobs() {
    const count = await prisma.$executeRaw`
        UPDATE "Memories" SET status = 'pending'
        WHERE status = 'processing' AND "updatedAt" < now() - make_interval(mins => ${STALE_MINUTES})
    `;
    if (count) log("warn", "requeued stale jobs", { count });
}

export function startWorker() {
    if (started || process.env.DISABLE_WORKER === "true") return;
    started = true;
    const recover = () => recoverStaleJobs().catch((e) => log("error", "stale job recovery failed", { error: String(e) }));
    // Picks up jobs a restart interrupted; then again hourly for an instance that crashed
    void recover().then(() => tick());
    setInterval(recover, IDLE_POLL_MS).unref();
    log("info", "worker started", { concurrency: CONCURRENCY, idlePollMinutes: Math.round(IDLE_POLL_MS / 60_000) });
}

/** Called after enqueueing so new memories start processing right away. */
export function wakeWorker() {
    if (!started) return;
    void tick();
}
