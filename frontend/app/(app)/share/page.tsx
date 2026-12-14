"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { AlertCircle, Check, Folder, Loader2, Pencil, Play, Plus } from "lucide-react";
import axios from "axios";
import {
    addMemory, addToCollection, createCollection, deleteMemory, errorMessage, getCollections, getMemoryStatuses,
    removeFromCollection, thumbnailSrc, updateMemory,
} from "@/app/services/api";
import { TYPE_META, memoryIcon } from "@/app/components/memory/typeMeta";
import type { Collection, Memory } from "@/app/types/memory";
import { MEMORIES_CHANGED, useShell } from "../AppShell";

/**
 * What the phone's share sheet sent. Apps put links in different fields: Chrome uses `url`,
 * Instagram, YouTube and most others put the link inside `text`, sometimes with words around it.
 */
function readShare(params: URLSearchParams) {
    const title = params.get("share_title")?.trim() || "";
    const text = params.get("share_text")?.trim() || "";
    const url = params.get("share_url")?.trim() || text.match(/https?:\/\/\S+/)?.[0] || "";
    // Words around a link ("Check out this video!") aren't worth keeping; a longer message is
    const rest = url ? text.replace(url, "").trim() : text;
    return {
        url,
        title: title && title !== url ? title : "",
        text: rest,
        context: url && rest.length >= 60 ? rest : "",
    };
}

type State =
    | { step: "saving" }
    | { step: "saved"; id: number }
    | { step: "removed" }
    | { step: "duplicate"; title: string }
    | { step: "error"; message: string }
    | { step: "empty" };

export default function SharePage() {
    return (
        <Suspense fallback={null}>
            <Share />
        </Suspense>
    );
}

/**
 * Target of the phone's share sheet (and Android's "Share to Brainly"): saves what was shared
 * straight away, with no form. Brainly fills in the title, summary and tags itself; adding a
 * note is optional.
 */
function Share() {
    const params = useSearchParams();
    const router = useRouter();
    const { refreshMe } = useShell();
    const savedId = Number(params.get("saved")) || null;
    const share = readShare(params);
    const [state, setState] = useState<State>(() =>
        savedId ? { step: "saved", id: savedId } : share.url || share.text ? { step: "saving" } : { step: "empty" }
    );
    const [memory, setMemory] = useState<Memory | null>(null);
    const started = useRef(false);

    const save = async (allowDuplicate = false) => {
        setState({ step: "saving" });
        try {
            const saved = share.url
                ? await addMemory({ type: "url", source_url: share.url, title: share.title || undefined, context: share.context || undefined, allowDuplicate })
                : await addMemory({ type: "note", note: share.text, title: share.title || undefined });
            // Swap the shared data for the memory id, so reloading this page doesn't save it twice
            router.replace(`/share?saved=${saved.id}`, { scroll: false });
            setState({ step: "saved", id: saved.id });
            window.dispatchEvent(new Event(MEMORIES_CHANGED));
            void refreshMe();
        } catch (err) {
            if (axios.isAxiosError(err) && err.response?.status === 409) {
                setState({ step: "duplicate", title: err.response.data?.message?.match(/"(.+)"/)?.[1] ?? "" });
            } else {
                setState({ step: "error", message: errorMessage(err, "Couldn't save this. Check your connection and try again.") });
            }
        }
    };

    // Save once, as soon as the page opens
    useEffect(() => {
        if (started.current || savedId || !(share.url || share.text)) return;
        started.current = true;
        void save();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Follow the memory while Brainly reads it, to show the title and summary it fills in
    const id = state.step === "saved" ? state.id : null;
    useEffect(() => {
        if (!id) return;
        let stop = false;
        let tries = 0;
        const poll = async () => {
            const [m] = await getMemoryStatuses([id]).catch(() => []);
            if (stop) return;
            if (m) setMemory(m);
            if (m && (m.status === "ready" || m.status === "failed")) return;
            if (++tries < 40) setTimeout(poll, 2500);
        };
        void poll();
        return () => {
            stop = true;
        };
    }, [id]);

    return (
        <div className="mx-auto grid min-h-[calc(100svh/var(--ui-zoom,1)-12rem)] w-full max-w-[520px] place-items-center">
            <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className={
                    // The saved screen has its own preview card; the other steps sit in one
                    state.step === "saved"
                        ? "grid w-full gap-5"
                        : "grid w-full gap-5 rounded-[22px] border border-outline-variant bg-surface-container-lowest p-6 shadow-[0_30px_60px_-40px_rgba(60,35,20,0.6)]"
                }
            >
                {state.step === "saving" && (
                    <div className="grid justify-items-center gap-3 py-6 text-center">
                        <Loader2 className="size-7 animate-spin text-on-surface-variant" />
                        <p className="font-headline text-2xl">Saving to your brain…</p>
                        <p className="max-w-full truncate text-sm text-on-surface-variant">{share.url || share.text}</p>
                    </div>
                )}

                {state.step === "saved" && (
                    <SavedView
                        id={state.id}
                        memory={memory}
                        onUndone={() => setState({ step: "removed" })}
                    />
                )}

                {state.step === "removed" && (
                    <div className="grid gap-3 text-center">
                        <p className="font-headline text-2xl">Removed</p>
                        <p className="text-sm text-on-surface-variant">It&apos;s no longer in your brain.</p>
                        <Link href="/library" className="justify-self-center text-sm underline underline-offset-4">Go to your Library</Link>
                    </div>
                )}

                {state.step === "duplicate" && (
                    <div className="grid gap-4">
                        <div className="flex items-center gap-3">
                            <span className="grid size-10 place-items-center rounded-full bg-surface-container-high">
                                <Check className="size-5" />
                            </span>
                            <div>
                                <p className="font-headline text-2xl leading-tight">Already in your brain</p>
                                <p className="text-[13px] text-on-surface-variant">{state.title ? `You saved this as “${state.title}”.` : "You saved this before."}</p>
                            </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Link href="/library" className="rounded-xl bg-primary-container px-4 py-2.5 text-[14px] font-medium text-white hover:bg-black">Open Library</Link>
                            <button type="button" onClick={() => save(true)} className="rounded-xl border border-outline-variant px-4 py-2.5 text-[14px] hover:border-on-surface">Save it again</button>
                        </div>
                    </div>
                )}

                {state.step === "error" && (
                    <div className="grid gap-4">
                        <p className="flex items-start gap-2 text-[14.5px] text-error">
                            <AlertCircle className="mt-0.5 size-4 flex-none" /> {state.message}
                        </p>
                        <button type="button" onClick={() => save()} className="justify-self-start rounded-xl bg-primary-container px-4 py-2.5 text-[14px] font-medium text-white hover:bg-black">Try again</button>
                    </div>
                )}

                {state.step === "empty" && (
                    <div className="grid gap-3 text-center">
                        <p className="font-headline text-2xl">Nothing to save</p>
                        <p className="text-sm text-on-surface-variant">Share a link, video or text to Brainly from any app, and it lands here.</p>
                        <Link href="/library" className="justify-self-center text-sm underline underline-offset-4">Go to your Library</Link>
                    </div>
                )}
            </motion.div>
        </div>
    );
}

const VIDEO_TYPES = new Set(["youtube", "reel", "tiktok"]);

/** The saved screen: what was saved, folders to drop it in, and an optional note. */
function SavedView({ id, memory, onUndone }: { id: number; memory: Memory | null; onUndone: () => void }) {
    const router = useRouter();
    // null until the user types: until then show what's already saved with it (e.g. the words
    // that came with a shared link)
    const [typed, setTyped] = useState<string | null>(null);
    const [noteOpen, setNoteOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const savedContext = (memory?.metadata?.context as string | undefined) ?? "";
    const note = typed ?? savedContext;

    const reading = !memory || memory.status === "pending" || memory.status === "processing";
    const savedThumb = memory?.metadata?.thumbnail_url as string | undefined;
    const thumb = memory && savedThumb ? thumbnailSrc(id, memory.type, savedThumb) : null;
    const meta = memory ? TYPE_META[memory.type as keyof typeof TYPE_META] : null;
    const { Icon } = memoryIcon(memory?.type ?? "note", memory?.source_url);
    const isVideo = !!memory && VIDEO_TYPES.has(memory.type);
    // Until Brainly has read it, the title is just the link: don't show that
    const title = reading && memory?.metadata?.auto_title ? null : memory?.title;

    const lastSaved = useRef<string | null>(null);
    const saveNote = async () => {
        const text = (typed ?? "").trim();
        if (typed === null || text === (lastSaved.current ?? savedContext.trim())) return;
        lastSaved.current = text;
        await updateMemory(id, { context: text }).catch(() => {
            lastSaved.current = null;
        });
    };

    const done = async () => {
        setBusy(true);
        await saveNote();
        router.push("/library");
    };

    const undo = async () => {
        setBusy(true);
        try {
            await deleteMemory(id);
            window.dispatchEvent(new Event(MEMORIES_CHANGED));
            onUndone();
        } catch {
            setBusy(false);
        }
    };

    return (
        <div className="grid gap-6">
            <div className="relative grid justify-items-center gap-3 text-center">
                <button type="button" onClick={undo} disabled={busy} className="absolute top-0 right-0 rounded-lg px-2 py-1 text-[13px] text-on-surface-variant hover:text-on-surface disabled:opacity-50">
                    Undo
                </button>

                {/* The save as a little card dropping onto the stack */}
                <div className="relative mt-2 h-[136px] w-[200px]">
                    <span className="absolute inset-x-[18px] top-[10px] -bottom-2 -rotate-5 rounded-2xl bg-surface-container-highest" />
                    <motion.div
                        initial={{ y: -24, rotate: -6, opacity: 0 }}
                        animate={{ y: 0, rotate: 2, opacity: 1 }}
                        transition={{ type: "spring", stiffness: 260, damping: 20 }}
                        className="absolute inset-0 overflow-hidden rounded-2xl bg-surface-container-high shadow-[0_20px_40px_-18px_rgba(60,35,20,0.6)]"
                    >
                        {thumb ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={thumb} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
                        ) : meta ? (
                            <span className="grid size-full place-items-center">
                                <Icon className={`size-10 ${meta.color}`} />
                            </span>
                        ) : (
                            // Not loaded yet: a plain shimmer, no placeholder icon
                            <span className="block size-full animate-pulse bg-surface-container-highest" />
                        )}
                        {thumb && meta && (
                            <span className="absolute top-2 left-2 flex items-center gap-1.5 rounded-full bg-black/55 py-1 pr-2.5 pl-1.5 text-[11px] font-semibold text-white backdrop-blur">
                                <span className="grid size-4 place-items-center rounded-[5px] bg-white">
                                    <Icon className={`size-3 ${meta.color}`} />
                                </span>
                                {meta.label}
                            </span>
                        )}
                        {thumb && isVideo && (
                            <span className="absolute top-1/2 left-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white/90 shadow-lg">
                                <Play className="ml-0.5 size-4.5 fill-on-surface text-on-surface" />
                            </span>
                        )}
                    </motion.div>
                    <motion.span
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{ type: "spring", stiffness: 400, damping: 16, delay: 0.25 }}
                        className="absolute -right-2.5 -bottom-2.5 z-10 grid size-10 place-items-center rounded-full border-[3px] border-surface bg-secondary text-white"
                    >
                        <Check className="size-4.5" strokeWidth={3} />
                    </motion.span>
                </div>

                <h1 className="mt-2 font-headline text-[27px] leading-tight font-medium">Saved to your brain</h1>
                {reading ? (
                    <span className="inline-flex items-center gap-2 rounded-full bg-surface-container px-3 py-1.5 text-[12.5px] text-on-surface-variant">
                        <span className="size-1.5 animate-pulse rounded-full bg-primary shadow-[0_0_0_3px_var(--color-tertiary-container)]" />
                        Reading it and adding a summary…
                    </span>
                ) : memory?.status === "failed" ? (
                    <p className="max-w-xs text-[13.5px] text-on-surface-variant">Saved, but Brainly couldn&apos;t read it yet. It will try again.</p>
                ) : (
                    <p className="line-clamp-2 max-w-xs text-[14px] leading-snug text-on-surface-variant [overflow-wrap:anywhere]">{title}</p>
                )}
            </div>

            <FolderPicker memoryId={id} memory={memory} />

            {noteOpen && (
                <textarea
                    autoFocus
                    rows={3}
                    value={note}
                    onChange={(e) => setTyped(e.target.value)}
                    onBlur={() => void saveNote()}
                    aria-label="Note"
                    placeholder="Why are you saving this? It helps you find it later."
                    className="w-full resize-none rounded-2xl border border-outline-variant bg-surface-container-lowest px-3.5 py-3 text-[14.5px] outline-none focus:border-on-surface/40"
                />
            )}

            <div className="grid grid-cols-2 gap-2.5">
                <button
                    type="button"
                    onClick={() => setNoteOpen((o) => !o)}
                    aria-expanded={noteOpen}
                    className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-outline-variant bg-surface-container-lowest text-[15px] font-semibold hover:border-on-surface"
                >
                    <Pencil className="size-4" /> {note.trim() ? "Edit note" : "Note"}
                </button>
                <button
                    type="button"
                    onClick={done}
                    disabled={busy}
                    className="flex h-12 items-center justify-center rounded-2xl bg-primary-container text-[15px] font-semibold text-white hover:bg-black disabled:opacity-70"
                >
                    {busy ? <Loader2 className="size-4 animate-spin" /> : "Done"}
                </button>
            </div>
        </div>
    );
}

/** Tile tints (background, icon colour), given out in the order folders were made, so neighbours differ. */
const FOLDER_TINTS: [string, string][] = [
    ["#f8ddd2", "#b4472b"],
    ["#e8e6d3", "#5f6a2e"],
    ["#e3ddf3", "#6b51a8"],
    ["#dbe7ef", "#2f6a8a"],
    ["#f3e6cc", "#946a1c"],
    ["#f1dde6", "#a3456e"],
];
const RECENT_KEY = "brainly.recentFolders";
/** Tiles shown before "Show all", so the Done button stays in reach */
const FIRST_TILES = 5;

function recentFolders(): number[] {
    try {
        const ids = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
        return Array.isArray(ids) ? ids.filter((n): n is number => typeof n === "number") : [];
    } catch {
        return [];
    }
}

function rememberFolder(folderId: number) {
    try {
        localStorage.setItem(RECENT_KEY, JSON.stringify([folderId, ...recentFolders().filter((n) => n !== folderId)].slice(0, 20)));
    } catch {
        // private mode: ordering just won't be remembered
    }
}

/** The user's collections (folders) as tiles: tap to drop the save in one or more, or make a new one. */
function FolderPicker({ memoryId, memory }: { memoryId: number; memory: Memory | null }) {
    const [folders, setFolders] = useState<Collection[] | null>(null);
    // What the user changed here, over the folders it was already in (e.g. after reloading this page)
    const [changes, setChanges] = useState<Map<number, boolean>>(new Map());
    const [showAll, setShowAll] = useState(false);
    const [creating, setCreating] = useState(false);
    const [name, setName] = useState("");
    const [error, setError] = useState("");

    useEffect(() => {
        getCollections()
            .then((list) => {
                // Folders used most recently first, the rest by name
                const order = recentFolders();
                const rank = (c: Collection) => (order.includes(c.id) ? order.indexOf(c.id) : order.length);
                setFolders([...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)));
            })
            .catch(() => setFolders([]));
    }, []);

    const savedIn = new Set(memory?.collections?.map((c) => c.id));
    const isIn = (folderId: number) => changes.get(folderId) ?? savedIn.has(folderId);
    const inCount = (folders ?? []).filter((c) => isIn(c.id)).length;
    // Counts came from the server before this save was added or removed here
    const countOf = (c: Collection) => c.memoryCount + (isIn(c.id) === savedIn.has(c.id) ? 0 : isIn(c.id) ? 1 : -1);

    // Each folder's colour: its place among the user's folders by age, so it stays put as the order changes
    const byAge = [...(folders ?? [])].map((c) => c.id).sort((a, b) => a - b);
    const tintOf = (folderId: number) => FOLDER_TINTS[Math.max(0, byAge.indexOf(folderId)) % FOLDER_TINTS.length];

    const setOne = (folderId: number, on: boolean) => setChanges((m) => new Map(m).set(folderId, on));

    const toggle = async (c: Collection) => {
        const on = !isIn(c.id);
        setError("");
        setOne(c.id, on);
        try {
            if (on) {
                await addToCollection(c.id, [memoryId]);
                rememberFolder(c.id);
            } else {
                await removeFromCollection(c.id, memoryId);
            }
        } catch (err) {
            setOne(c.id, !on);
            setError(errorMessage(err, "Couldn't update that folder. Try again."));
        }
    };

    const create = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = name.trim();
        if (!trimmed) {
            setCreating(false);
            return;
        }
        setError("");
        try {
            const c = await createCollection(trimmed);
            await addToCollection(c.id, [memoryId]);
            rememberFolder(c.id);
            // memoryCount 0 + the save added here (counted by countOf) = 1
            setFolders((f) => [{ ...c, memoryCount: 0 }, ...(f ?? [])]);
            setOne(c.id, true);
            setName("");
            setCreating(false);
        } catch (err) {
            setError(errorMessage(err, "Couldn't create that folder. Try again."));
        }
    };

    const visible = folders && !showAll ? folders.slice(0, FIRST_TILES) : folders;
    const hidden = (folders?.length ?? 0) - (visible?.length ?? 0);
    const tile = "relative flex h-[84px] flex-col justify-between rounded-2xl border-[1.5px] p-3 text-left transition-colors";

    return (
        <div className="grid gap-2.5">
            <div className="flex items-baseline justify-between">
                <p className="text-[15px] font-semibold">Drop it in a folder</p>
                <p className="text-[12.5px] text-on-surface-variant">{inCount ? `In ${inCount} folder${inCount > 1 ? "s" : ""}` : "Optional"}</p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
                {visible === null
                    ? [0, 1, 2, 3].map((i) => <span key={i} className="h-[84px] animate-pulse rounded-2xl bg-surface-container-high" />)
                    : visible.map((c) => {
                          const on = isIn(c.id);
                          const [bg, fg] = tintOf(c.id);
                          const n = countOf(c);
                          return (
                              <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => toggle(c)}
                                  aria-pressed={on}
                                  style={{ background: bg }}
                                  className={`${tile} ${on ? "border-on-surface" : "border-transparent hover:border-on-surface/25"}`}
                              >
                                  <span className="grid size-[26px] place-items-center rounded-lg bg-white/65" style={{ color: fg }}>
                                      <Folder className="size-[15px]" />
                                  </span>
                                  <span className="grid min-w-0">
                                      <span className="truncate text-[14.5px] font-semibold">{c.name}</span>
                                      <span className="text-[12px] text-on-surface/65">
                                          {n} save{n === 1 ? "" : "s"}
                                      </span>
                                  </span>
                                  {on && (
                                      <span className="absolute top-2.5 right-2.5 grid size-[22px] place-items-center rounded-full bg-on-surface text-white">
                                          <Check className="size-3" strokeWidth={3.2} />
                                      </span>
                                  )}
                              </button>
                          );
                      })}
                {creating ? (
                    <form onSubmit={create} className={`${tile} justify-center border-on-surface/40 bg-surface-container-lowest`}>
                        <input
                            autoFocus
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            onBlur={() => !name.trim() && setCreating(false)}
                            maxLength={60}
                            placeholder="Folder name"
                            aria-label="New folder name"
                            enterKeyHint="done"
                            className="w-full bg-transparent text-[14.5px] font-semibold outline-none"
                        />
                        <span className="text-[11.5px] text-on-surface-variant">Press Enter to create</span>
                    </form>
                ) : (
                    <button
                        type="button"
                        onClick={() => setCreating(true)}
                        className="flex h-[84px] items-center justify-center gap-2 rounded-2xl border-[1.5px] border-dashed border-outline-variant text-[14px] font-semibold text-on-surface-variant hover:border-outline hover:text-on-surface"
                    >
                        <Plus className="size-4" /> New folder
                    </button>
                )}
            </div>
            {hidden > 0 && (
                <button type="button" onClick={() => setShowAll(true)} className="justify-self-center text-[13px] text-on-surface-variant underline underline-offset-4 hover:text-on-surface">
                    Show all {folders!.length} folders
                </button>
            )}
            {error && <p className="text-[12.5px] text-error">{error}</p>}
        </div>
    );
}
