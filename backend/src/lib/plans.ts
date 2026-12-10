import { prisma } from "db";

export interface PlanLimits {
    name: "free" | "premium";
    maxMemories: number;
    chatsPerDay: number;
    maxUploadMb: number;
}

export const PLANS: Record<"free" | "premium", PlanLimits> = {
    free: { name: "free", maxMemories: 200, chatsPerDay: 30, maxUploadMb: 10 },
    premium: { name: "premium", maxMemories: 5000, chatsPerDay: 500, maxUploadMb: 25 },
};

export function planFor(isPremium: boolean): PlanLimits {
    return isPremium ? PLANS.premium : PLANS.free;
}

export function todayKey(date = new Date()): string {
    return date.toISOString().slice(0, 10);
}

export async function getUsage(userId: number) {
    const [user, memoryCount, usage] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { isPremium: true } }),
        prisma.memories.count({ where: { userId } }),
        prisma.userUsage.findUnique({ where: { userId_day: { userId, day: todayKey() } } }),
    ]);
    const plan = planFor(Boolean(user?.isPremium));
    return { plan, memoryCount, chatsToday: usage?.chat_count ?? 0 };
}

export async function canAddMemories(userId: number, count = 1): Promise<{ ok: boolean; message?: string }> {
    const { plan, memoryCount } = await getUsage(userId);
    if (memoryCount + count > plan.maxMemories) {
        return { ok: false, message: `Your ${plan.name === "premium" ? "Pro" : "Free"} plan holds ${plan.maxMemories} memories. Upgrade to Pro for more room.` };
    }
    return { ok: true };
}

/**
 * Counts one AI answer against today's quota, or refuses when it's used up. Counted first and
 * checked after, so several requests at once can't all slip under the limit.
 */
export async function consumeChat(userId: number): Promise<{ ok: boolean; message?: string }> {
    const [user, usage] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { isPremium: true } }),
        prisma.userUsage.upsert({
            where: { userId_day: { userId, day: todayKey() } },
            update: { chat_count: { increment: 1 } },
            create: { userId, day: todayKey(), chat_count: 1 },
        }),
    ]);
    const plan = planFor(Boolean(user?.isPremium));
    if (usage.chat_count > plan.chatsPerDay) {
        await refundChat(userId);
        return { ok: false, message: `You've used all ${plan.chatsPerDay} AI answers for today on the ${plan.name === "premium" ? "Pro" : "Free"} plan.` };
    }
    return { ok: true };
}

/** Gives back an answer that was counted but never delivered (the AI call failed). */
export async function refundChat(userId: number) {
    await prisma.userUsage.updateMany({
        where: { userId, day: todayKey(), chat_count: { gt: 0 } },
        data: { chat_count: { decrement: 1 } },
    }).catch(() => undefined);
}
