"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { AlertCircle, Check, Loader2, Pencil, Play, Plus, Sparkles } from "lucide-react";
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

/** The saved screen: a preview of what was saved, folders to put it in, and an optional note. */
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
    // Until Brainly has read it, the title is just the link: don't show that as a headline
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

    const finish = async (href: string) => {
        setBusy(true);
        await saveNote();
        router.push(href);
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
        <div className="grid gap-5">
            <div className="flex items-center justify-between gap-3">
                <motion.span
                    initial={{ scale: 0.85, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: "spring", stiffness: 400, damping: 22 }}
                    className="inline-flex items-center gap-2 rounded-full bg-secondary-container py-1.5 pr-3.5 pl-1.5 text-[13.5px] font-semibold text-on-secondary-fixed"
                >
                    <span className="grid size-5 place-items-center rounded-full bg-secondary text-white">
                        <Check className="size-3" strokeWidth={3} />
                    </span>
                    Saved to your brain
                </motion.span>
                <button type="button" onClick={undo} disabled={busy} className="rounded-lg px-2 py-1 text-[13px] text-on-surface-variant hover:text-on-surface disabled:opacity-50">
                    Undo
                </button>
            </div>

            <div className="rounded-[20px] border border-outline-variant/70 bg-surface-container-lowest p-2.5 shadow-[0_24px_50px_-36px_rgba(60,35,20,0.55)]">
                {thumb ? (
                    <div className="relative aspect-video overflow-hidden rounded-2xl bg-surface-container-high">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={thumb} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
                        {meta && (
                            <span className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-black/55 py-1 pr-2.5 pl-1.5 text-[11.5px] font-semibold text-white backdrop-blur">
                                <span className="grid size-4 place-items-center rounded-[5px] bg-white">
                                    <Icon className={`size-3 ${meta.color}`} />
                                </span>
                                {meta.label}
                            </span>
                        )}
                        {isVideo && (
                            <span className="absolute top-1/2 left-1/2 grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white/90 shadow-lg">
                                <Play className="ml-0.5 size-5 fill-on-surface text-on-surface" />
                            </span>
                        )}
                    </div>
                ) : (
                    <div className="flex items-center gap-3 rounded-2xl bg-surface p-3">
                        <span className="grid size-12 flex-none place-items-center rounded-xl bg-surface-container-high">
                            {meta ? <Icon className={`size-6 ${meta.color}`} /> : <Sparkles className="size-6 text-primary" />}
                        </span>
                        <span className="text-[11px] font-semibold tracking-[0.08em] text-on-surface-variant uppercase">{meta?.label ?? "Saving"}</span>
                    </div>
                )}

                <div className="grid gap-2 px-1.5 pt-3 pb-1">
                    {title ? (
                        <h1 className="font-headline text-[21px] leading-snug font-medium [overflow-wrap:anywhere]">{title}</h1>
                    ) : (
                        <div className="h-6 w-3/4 animate-pulse rounded-md bg-surface-container-high" />
                    )}
                    {memory?.summary ? (
                        <p className="line-clamp-3 text-[13.5px] leading-relaxed text-on-surface-variant">{memory.summary}</p>
                    ) : reading ? (
                        <p className="flex items-center gap-1.5 text-[13px] text-on-surface-variant">
                            <Loader2 className="size-3.5 animate-spin" /> Reading it and adding a summary and tags…
                        </p>
                    ) : memory?.status === "failed" ? (
                        <p className="text-[13px] text-on-surface-variant">Saved, but Brainly couldn&apos;t read it yet. It will try again.</p>
                    ) : null}
                    {!!memory?.tags.length && (
                        <div className="flex flex-wrap gap-1.5">
                            {memory.tags.slice(0, 4).map((t) => (
                                <span key={t} className="rounded-full bg-surface-container-high px-2.5 py-1 text-[11.5px] text-on-surface-variant">#{t}</span>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            <FolderPicker memoryId={id} memory={memory} />

            {noteOpen ? (
                <textarea
                    autoFocus
                    rows={3}
                    value={note}
                    onChange={(e) => setTyped(e.target.value)}
                    onBlur={() => void saveNote()}
                    aria-label="Note"
                    placeholder="Why are you saving this? It helps you find it later."
                    className="w-full resize-none rounded-2xl border border-outline-variant bg-surface px-3.5 py-3 text-[14.5px] outline-none focus:border-on-surface/40"
                />
            ) : (
                <button
                    type="button"
                    onClick={() => setNoteOpen(true)}
                    className="flex h-12 items-center gap-2.5 rounded-2xl bg-surface-container px-3.5 text-left text-[14px] text-on-surface-variant hover:text-on-surface"
                >
                    <Pencil className="size-4 flex-none" />
                    <span className="truncate">{note.trim() ? note : "Add a note: why are you saving this?"}</span>
                </button>
            )}

            <div className="flex gap-2.5">
                <button
                    type="button"
                    onClick={() => finish("/library")}
                    disabled={busy}
                    className="flex h-12 flex-1 items-center justify-center rounded-2xl bg-primary-container text-[15px] font-semibold text-white hover:bg-black disabled:opacity-70"
                >
                    {busy ? <Loader2 className="size-4 animate-spin" /> : "Done"}
                </button>
                <button
                    type="button"
                    onClick={() => finish("/chat")}
                    disabled={busy}
                    aria-label="Ask your brain"
                    title="Ask your brain"
                    className="grid size-12 place-items-center rounded-2xl border border-outline-variant bg-surface-container-lowest hover:border-on-surface disabled:opacity-70"
                >
                    <Sparkles className="size-4.5" />
                </button>
            </div>
        </div>
    );
}

const FOLDER_COLORS = ["#c4552f", "#5f6a2e", "#6b51a8", "#2f6a8a", "#946a1c", "#b4472b"];
const RECENT_KEY = "brainly.recentFolders";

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

/** Chips for the user's collections (folders): tap to put the save in one or more, or make a new one. */
function FolderPicker({ memoryId, memory }: { memoryId: number; memory: Memory | null }) {
    const [folders, setFolders] = useState<Collection[] | null>(null);
    // What the user changed here, over the folders it was already in (e.g. after reloading this page)
    const [changes, setChanges] = useState<Map<number, boolean>>(new Map());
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
            setFolders((f) => [{ ...c, memoryCount: 1 }, ...(f ?? [])]);
            setOne(c.id, true);
            setName("");
            setCreating(false);
        } catch (err) {
            setError(errorMessage(err, "Couldn't create that folder. Try again."));
        }
    };

    const chip = "flex h-10 flex-none items-center gap-2 rounded-xl border px-3.5 text-[14px] font-medium transition-colors";

    return (
        <div className="grid gap-2.5">
            <div className="flex items-baseline justify-between">
                <p className="text-[15px] font-semibold">Add to folder</p>
                <p className="text-[12.5px] text-on-surface-variant">{inCount ? `In ${inCount} folder${inCount > 1 ? "s" : ""}` : "Pick one or more"}</p>
            </div>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
                {creating ? (
                    <form onSubmit={create} className="flex-none">
                        <input
                            autoFocus
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            onBlur={() => !name.trim() && setCreating(false)}
                            maxLength={60}
                            placeholder="Folder name"
                            aria-label="New folder name"
                            enterKeyHint="done"
                            className="h-10 w-40 rounded-xl border border-on-surface/40 bg-surface-container-lowest px-3.5 text-[14px] outline-none"
                        />
                    </form>
                ) : (
                    <button type="button" onClick={() => setCreating(true)} className={`${chip} border-dashed border-outline text-on-surface-variant hover:text-on-surface`}>
                        <Plus className="size-4" /> New
                    </button>
                )}
                {folders === null
                    ? [0, 1, 2].map((i) => <span key={i} className="h-10 w-24 flex-none animate-pulse rounded-xl bg-surface-container-high" />)
                    : folders.map((c) => {
                          const on = isIn(c.id);
                          return (
                              <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => toggle(c)}
                                  aria-pressed={on}
                                  className={`${chip} ${on ? "border-primary-container bg-primary-container text-white" : "border-outline-variant bg-surface-container-lowest hover:border-on-surface/50"}`}
                              >
                                  {on ? (
                                      <Check className="size-4" strokeWidth={2.5} />
                                  ) : (
                                      <span className="size-2 rounded-[3px]" style={{ background: FOLDER_COLORS[c.id % FOLDER_COLORS.length] }} />
                                  )}
                                  <span className="max-w-40 truncate">{c.name}</span>
                              </button>
                          );
                      })}
            </div>
            {folders?.length === 0 && !creating && <p className="text-[12.5px] text-on-surface-variant">No folders yet. Tap New to make your first one.</p>}
            {error && <p className="text-[12.5px] text-error">{error}</p>}
        </div>
    );
}
