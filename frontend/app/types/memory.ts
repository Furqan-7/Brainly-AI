// ─────────────────────────────────────────────────────────────
// Shared memory types — single source of truth
// ─────────────────────────────────────────────────────────────

export type MemoryType =
    | "youtube"
    | "pdf"
    | "tweet"
    | "url"
    | "note"
    | "image"
    | "reel"
    | "tiktok"
    | "audio";

export type MemoryStatus = "pending" | "processing" | "ready" | "failed";

export interface CollectionRef {
    id: number;
    name: string;
}

export interface Memory {
    id: number;
    userId: number;
    type: MemoryType;
    title: string;
    source_url: string | null;
    file_path: string | null;
    note: string | null;
    status: MemoryStatus;
    // thumbnail_url, description, context, author, duration, canonical_url…
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    metadata: Record<string, any> | null;
    summary: string | null;
    tags: string[];
    starred: boolean;
    archived: boolean;
    error: string | null;
    attempts: number;
    createdAt: string;
    collections?: CollectionRef[];
}

export type MemoryView = "recent" | "starred" | "archived";

export type MemorySort = "newest" | "oldest";

/** Totals for the library tabs and the sidebar (archived memories only count in `archived`) */
export interface MemoryCounts {
    total: number;
    types: Partial<Record<MemoryType, number>>;
    starred: number;
    archived: number;
    thisWeek: number;
}

export interface MemoryQuery {
    sort?: MemorySort;
    view?: MemoryView;
    types?: MemoryType[];
    q?: string;
    tag?: string;
    collectionId?: number;
}

// ─────────────────────────────────────────────────────────────
// Chat / AI types
// ─────────────────────────────────────────────────────────────

export interface Source {
    /** Citation number used as [n] in the answer */
    n: number;
    memoryId: number;
    title: string;
    type: MemoryType | string;
    source_url: string | null;
    has_file: boolean;
    thumbnail: string | null;
    /** Short text for cards: the memory's summary, or the start of the passage */
    snippet: string;
    /** The part of the memory the answer was built from (missing on chats saved before it existed) */
    passage?: string;
    /** AI summary of the whole memory */
    summary?: string | null;
    score: number;
    /** Website name for links */
    site_name?: string | null;
    /** Channel or account for videos and reels */
    author?: string | null;
    /** Video length, e.g. "12:04" */
    duration?: string | null;
    /** When the memory was saved (ISO date) */
    savedAt?: string | null;
    /** For YouTube videos: the second the matched passage starts at (opens the video there) */
    timestamp?: number | null;
}

export interface SearchFilters {
    types?: MemoryType[];
    from?: string;
    to?: string;
    collectionId?: number;
}

export interface ChatMessage {
    id?: number;
    role: "user" | "assistant";
    content: string;
    sources?: Source[];
    streaming?: boolean;
    error?: string;
    /** The error is a plan limit, so the plans page is offered */
    upgrade?: boolean;
}

export interface ConversationSummary {
    id: number;
    title: string;
    updatedAt: string;
}

// ─────────────────────────────────────────────────────────────
// Account, collections, insights
// ─────────────────────────────────────────────────────────────

export interface Plan {
    name: "free" | "premium";
    maxMemories: number;
    chatsPerDay: number;
    maxUploadMb: number;
}

export interface Me {
    user: {
        id: number; username: string; email: string; isPremium: boolean; createdAt: string;
        /** Whether they've confirmed the email (via the emailed link, a password reset, or Google / GitHub) */
        emailVerified: boolean;
        /** False for Google / GitHub-only accounts */
        hasPassword: boolean;
        /** Already asked to be told when Pro launches */
        proInterest?: boolean;
    };
    plan: Plan;
    usage: { memoryCount: number; chatsToday: number };
}

/** A signed-in browser extension (or a copied token) */
export interface Device {
    id: string;
    name: string;
    createdAt: string;
    lastUsedAt: string;
    current: boolean;
}

export interface Collection {
    id: number;
    name: string;
    description: string | null;
    shareSlug: string | null;
    memoryCount: number;
    createdAt: string;
}

export interface PublicMemory {
    id: number;
    title: string;
    type: MemoryType;
    source_url: string | null;
    summary: string | null;
    tags: string[];
    has_file: boolean;
    thumbnail_url: string | null;
    description: string | null;
    createdAt: string;
}

export interface RediscoverItem {
    id: number;
    title: string;
    type: MemoryType;
    source_url: string | null;
    summary: string | null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    metadata: Record<string, any> | null;
    tags: string[];
    createdAt: string;
    reviewInterval: number;
    has_file: boolean;
}

export interface GraphNode {
    id: number;
    title: string;
    type: MemoryType;
    tags: string[];
    source_url: string | null;
    starred: boolean;
}

export interface GraphEdge {
    source: number;
    target: number;
    similarity: number;
}
