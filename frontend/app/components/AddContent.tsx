"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import axios from "axios";
import {
    AlertCircle,
    Check,
    ClipboardPaste,
    FileText,
    FolderInput,
    Globe,
    Image as ImageIcon,
    Loader2,
    Mic,
    PenLine,
    Plus,
    Sparkles,
    Square,
    StickyNote,
    Upload,
    X,
} from "lucide-react";
import { addMemory, createCollection, errorMessage, importFiles, previewLinks, type LinkPreview } from "../services/api";
import type { Collection } from "../types/memory";
import { BRAND_COLORS, BRAND_LABELS, BrandLogo, siteLogo, type LogoName } from "./brand/logos";
import { memoryIcon, TYPE_META } from "./memory/typeMeta";
import { collectionColor } from "../lib/collectionColor";

// ─── What's in the box ─────────────────────────────────────────────────────────────────────

type LinkType = "url" | "youtube" | "reel" | "tiktok" | "tweet";
type FileType = "pdf" | "image" | "audio";

type Item =
    | { key: string; kind: "link"; url: string; type: LinkType }
    | { key: string; kind: "file"; file: File; type: FileType }
    | { key: string; kind: "import"; files: File[] }
    | { key: string; kind: "note"; text: string };

type SaveState = { state: "saving" } | { state: "saved" } | { state: "skipped"; message: string } | { state: "failed"; message: string };

const URL_RE = /https?:\/\/[^\s<>"'`]+/gi;
const MAX_LINKS = 20;

/** Links in pasted text, without trailing punctuation from the sentence around them. */
export function extractUrls(text: string): string[] {
    const found = (text.match(URL_RE) ?? []).map((u) => u.replace(/[.,;:!?)\]}>]+$/, ""));
    return [...new Set(found)];
}

/** Same rules as the API (routes/content.ts detectType), so the right logo shows before it answers. */
export function detectLinkType(url: string): LinkType {
    if (/^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?|shorts\/|embed\/|live\/)|youtu\.be\/)/i.test(url)) return "youtube";
    if (/^https?:\/\/(?:www\.)?instagram\.com\/(?:reel|reels|p|tv)\/[\w-]+/i.test(url)) return "reel";
    if (/^https?:\/\/(?:www\.|vm\.|vt\.|m\.)?tiktok\.com\//i.test(url)) return "tiktok";
    if (/^https?:\/\/(?:www\.|mobile\.)?(?:twitter|x)\.com\/[^/]+\/status\/\d+/i.test(url)) return "tweet";
    return "url";
}

const IMPORT_EXT = /\.(md|markdown|txt|html?|docx|csv|zip)$/i;
const AUDIO_EXT = /\.(m4a|mp3|wav|webm|ogg|aac|flac)$/i;

function fileType(f: File): FileType | "import" | null {
    if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) return "pdf";
    if (f.type.startsWith("image/")) return "image";
    if (f.type.startsWith("audio/") || AUDIO_EXT.test(f.name)) return "audio";
    if (IMPORT_EXT.test(f.name)) return "import";
    return null;
}

const UPLOAD_ACCEPT = ".pdf,image/*,audio/*,.m4a,.mp3,.wav,.webm,.ogg,.md,.markdown,.txt,.html,.htm,.docx,.csv,.zip";
const IMPORT_ACCEPT = ".md,.markdown,.txt,.html,.htm,.docx,.csv,.zip";

const LINK_LABEL: Record<LinkType, string> = {
    url: "Web page",
    youtube: "YouTube video",
    reel: "Instagram Reel",
    tiktok: "TikTok",
    tweet: "Post on X",
};

function linkLabel(type: LinkType, url: string): string {
    if (type !== "url") return LINK_LABEL[type];
    const brand = siteLogo(url);
    return brand ? BRAND_LABELS[brand] : LINK_LABEL.url;
}

function hostOf(url: string): string {
    try {
        return new URL(url).hostname.replace(/^www\./, "");
    } catch {
        return url;
    }
}

const SAVE_LINK_LABEL: Record<LinkType, string> = {
    url: "Save link",
    youtube: "Save video",
    reel: "Save reel",
    tiktok: "Save TikTok",
    tweet: "Save post",
};

/** An import that skipped something (already saved, over the plan's limit): not an error, but worth saying. */
class SkipError extends Error { }

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 1024 * 1024 ? 2 : 1)} MB`;

// ─── Voice recorder ─────────────────────────────────────────────────────────────────────────

/** Records a voice note in the browser with MediaRecorder. */
function useRecorder(onRecorded: (file: File) => void) {
    const [recording, setRecording] = useState(false);
    const [seconds, setSeconds] = useState(0);
    const [error, setError] = useState("");
    const recorderRef = useRef<MediaRecorder | null>(null);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const start = async () => {
        setError("");
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const recorder = new MediaRecorder(stream);
            const chunks: Blob[] = [];
            recorder.ondataavailable = (e) => chunks.push(e.data);
            recorder.onstop = () => {
                stream.getTracks().forEach((t) => t.stop());
                const type = recorder.mimeType || "audio/webm";
                const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
                onRecorded(new File(chunks, `voice-note-${Date.now()}.${ext}`, { type: type.split(";")[0] }));
            };
            recorder.start();
            recorderRef.current = recorder;
            setSeconds(0);
            setRecording(true);
            timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
        } catch {
            setError("Microphone access was blocked.");
        }
    };

    const stop = () => {
        recorderRef.current?.stop();
        if (timerRef.current) clearInterval(timerRef.current);
        setRecording(false);
    };

    useEffect(() => () => {
        if (timerRef.current) clearInterval(timerRef.current);
        if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    }, []);

    return { recording, seconds, error, start, stop };
}

// ─── Small pieces ───────────────────────────────────────────────────────────────────────────

/** The platform's real logo, or the type's icon on a tinted square. */
function ItemIcon({ item, size = "md" }: { item: Item; size?: "sm" | "md" }) {
    const box = size === "md" ? "size-9 rounded-[10px]" : "size-8 rounded-[9px]";
    const glyph = size === "md" ? "size-[18px]" : "size-4";
    if (item.kind === "link") {
        const { Icon, color, brand } = memoryIcon(item.type, item.url);
        return (
            <span className={`${box} grid flex-none place-items-center ${brand ? "bg-surface-container-lowest shadow-[inset_0_0_0_1px_var(--color-outline-variant)]" : "bg-primary/10"}`}>
                <Icon className={`${glyph} ${brand ? color : "text-primary"}`} />
            </span>
        );
    }
    if (item.kind === "note") return <span className={`${box} grid flex-none place-items-center bg-yellow-500/15`}><StickyNote className={`${glyph} text-yellow-700`} /></span>;
    if (item.kind === "import") return <span className={`${box} grid flex-none place-items-center bg-on-surface/8`}><FolderInput className={`${glyph} text-on-surface`} /></span>;
    const meta = TYPE_META[item.type];
    return (
        <span className={`${box} grid flex-none place-items-center text-white ${meta.chip}`}>
            <meta.icon className={size === "md" ? "size-4" : "size-3.5"} />
        </span>
    );
}

function Shimmer({ className }: { className: string }) {
    return <span className={`block animate-pulse rounded-md bg-on-surface/8 ${className}`} />;
}

/** "Instagram Reel detected": what Brainly understood the paste to be. */
function DetectedChip({ item }: { item: Item }) {
    let label = "Note";
    if (item.kind === "link") label = linkLabel(item.type, item.url);
    else if (item.kind === "file") label = item.type === "pdf" ? "PDF" : item.type === "image" ? "Image" : "Voice note";
    else if (item.kind === "import") label = `Import · ${item.files.length} file${item.files.length === 1 ? "" : "s"}`;
    const brand: LogoName | null = item.kind === "link" ? memoryIcon(item.type, item.url).brand : null;
    return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 py-1 pr-2.5 pl-1.5 text-[12px] font-semibold text-primary">
            {brand ? (
                <span className="grid size-[18px] place-items-center rounded-full bg-white"><BrandLogo name={brand} color={BRAND_COLORS[brand]} className="size-3" /></span>
            ) : (
                <Sparkles className="size-3.5" />
            )}
            {label} detected
        </span>
    );
}

function PreviewImage({ src, tall }: { src?: string | null; tall: boolean }) {
    const [failed, setFailed] = useState(false);
    if (!src || failed) return null;
    return (
        // eslint-disable-next-line @next/next/no-img-element -- remote preview image
        <img
            src={src}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className={`flex-none rounded-[10px] bg-surface-container-high object-cover ${tall ? "h-[104px] w-[78px]" : "h-[72px] w-[116px]"}`}
        />
    );
}

/** The full preview for a single link: picture, title, author. */
function LinkCard({ item, preview }: { item: Extract<Item, { kind: "link" }>; preview?: LinkPreview | "loading" }) {
    const loading = preview === "loading" || preview === undefined;
    const p = loading ? null : preview;
    const tall = item.type === "reel" || item.type === "tiktok";
    const byline = p?.author ? (item.type === "youtube" || item.type === "url" ? p.author : `@${p.author.replace(/^@/, "")}`) : null;
    return (
        <div className="mt-3 flex gap-3 rounded-[14px] border border-outline-variant bg-surface-container-lowest p-2.5">
            {loading ? <Shimmer className={tall ? "h-[104px] w-[78px] flex-none" : "h-[72px] w-[116px] flex-none"} /> : <PreviewImage src={p?.image} tall={tall} />}
            <div className="grid min-w-0 flex-1 content-start gap-1">
                {loading ? (
                    <>
                        <Shimmer className="h-3.5 w-4/5" />
                        <Shimmer className="h-3 w-2/5" />
                        <span className="mt-1 text-[11.5px] text-on-surface-variant">Taking a look…</span>
                    </>
                ) : (
                    <>
                        <p className="line-clamp-2 text-[14px] leading-snug font-semibold text-on-surface">{p?.title || hostOf(item.url)}</p>
                        <p className="truncate text-[12px] text-on-surface-variant">
                            {[byline, p?.siteName && p.siteName !== byline ? p.siteName : null].filter(Boolean).join(" · ") || hostOf(item.url)}
                        </p>
                        {p?.description && item.type === "url" && <p className="line-clamp-2 text-[12px] leading-snug text-on-surface-variant/90">{p.description}</p>}
                        {!p?.title && <p className="text-[11.5px] text-on-surface-variant">Brainly reads it after saving and names it for you.</p>}
                    </>
                )}
            </div>
        </div>
    );
}

function FileCard({ item }: { item: Extract<Item, { kind: "file" }> }) {
    const url = useMemo(() => (item.type === "image" ? URL.createObjectURL(item.file) : null), [item]);
    useEffect(() => () => {
        if (url) URL.revokeObjectURL(url);
    }, [url]);
    return (
        <div className="mt-3 flex items-center gap-3 rounded-[14px] border border-outline-variant bg-surface-container-lowest p-2.5">
            {url ? (
                // eslint-disable-next-line @next/next/no-img-element -- local image preview
                <img src={url} alt="" className="h-[64px] w-[88px] flex-none rounded-[10px] object-cover" />
            ) : (
                <ItemIcon item={item} />
            )}
            <div className="min-w-0">
                <p className="truncate text-[14px] font-semibold text-on-surface">{item.file.name}</p>
                <p className="text-[12px] text-on-surface-variant">
                    {mb(item.file.size)} · {item.type === "pdf" ? "Brainly reads every page (scans too)" : item.type === "audio" ? "Transcribed automatically" : "Text in it is read too"}
                </p>
            </div>
        </div>
    );
}

function StatusPill({ save, preview }: { save?: SaveState; preview?: LinkPreview | "loading" }) {
    if (save?.state === "saving") return <Loader2 className="size-4 flex-none animate-spin text-on-surface-variant" />;
    if (save?.state === "saved") return <span className="flex items-center gap-1 rounded-full bg-emerald-600/12 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700"><Check className="size-3" />Saved</span>;
    if (save?.state === "skipped") return <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-bold text-amber-800" title={save.message}>Skipped</span>;
    if (save?.state === "failed") return <span className="rounded-full bg-error/12 px-2 py-0.5 text-[10.5px] font-bold text-error" title={save.message}>Failed</span>;
    if (preview === "loading") return <Loader2 className="size-3.5 flex-none animate-spin text-on-surface-variant/60" />;
    if (preview && preview.error) return <span className="rounded-full bg-error/12 px-2 py-0.5 text-[10.5px] font-bold text-error" title={preview.error}>Can&apos;t save</span>;
    if (preview && preview.duplicate) return <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap text-amber-800">Saved before</span>;
    return <span className="rounded-full bg-emerald-600/12 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700">New</span>;
}

function ItemRow({ item, preview, save, onRemove }: { item: Item; preview?: LinkPreview | "loading"; save?: SaveState; onRemove?: () => void }) {
    const p = preview && preview !== "loading" ? preview : null;
    let title = "";
    let sub = "";
    if (item.kind === "link") {
        title = p?.title || hostOf(item.url);
        sub = [linkLabel(item.type, item.url), p?.author ? (item.type === "url" || item.type === "youtube" ? p.author : `@${p.author.replace(/^@/, "")}`) : hostOf(item.url)].join(" · ");
    } else if (item.kind === "file") {
        title = item.file.name;
        sub = `${item.type === "pdf" ? "PDF" : item.type === "image" ? "Image" : "Voice note"} · ${mb(item.file.size)}`;
    } else if (item.kind === "import") {
        title = item.files.length === 1 ? item.files[0].name : `${item.files.length} files to import`;
        sub = "Notion, Google Docs, Markdown or bookmarks";
    } else {
        title = item.text.split("\n")[0].slice(0, 120);
        sub = "Note";
    }
    return (
        <div className="group flex items-center gap-2.5 border-b border-on-surface/6 py-2 last:border-b-0">
            <ItemIcon item={item} size="sm" />
            <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-on-surface">{title}</p>
                <p className="truncate text-[11.5px] text-on-surface-variant">{sub}</p>
            </div>
            <StatusPill save={save} preview={preview} />
            {onRemove && !save && (
                <button type="button" onClick={onRemove} title="Remove" className="grid size-6 flex-none place-items-center rounded-md text-on-surface-variant opacity-60 hover:bg-on-surface/8 hover:opacity-100 cursor-pointer">
                    <X className="size-3.5" />
                </button>
            )}
        </div>
    );
}

const SOURCES: { logo?: LogoName; label: string; icon?: typeof Globe }[] = [
    { icon: Globe, label: "Websites" },
    { logo: "YouTube", label: "YouTube" },
    { logo: "Instagram", label: "Reels" },
    { logo: "TikTok", label: "TikTok" },
    { logo: "X", label: "Posts" },
    { icon: FileText, label: "PDFs" },
    { icon: ImageIcon, label: "Images" },
];

// ─── The box ────────────────────────────────────────────────────────────────────────────────

export default function AddContent({
    isAddContentOpen,
    setIsAddContentOpen,
    onSaved,
    collections = [],
    initial,
}: {
    isAddContentOpen: boolean;
    setIsAddContentOpen: (open: boolean) => void;
    onSaved: () => void;
    collections?: Collection[];
    /** Prefill from the share sheet, the browser extension, or something pasted / dropped on the page */
    initial?: { title?: string; url?: string; text?: string; files?: File[] };
}) {
    const [text, setText] = useState(() => [initial?.url, initial?.text].filter(Boolean).join("\n"));
    const [files, setFiles] = useState<File[]>(initial?.files ?? []);
    const [title, setTitle] = useState(initial?.title ?? "");
    const [context, setContext] = useState("");
    const [tags, setTags] = useState("");
    const [showMore, setShowMore] = useState(false);
    const [writing, setWriting] = useState(false);
    const [cols, setCols] = useState<Collection[]>(collections);
    const [collectionId, setCollectionId] = useState<number | null>(null);
    const [newCollection, setNewCollection] = useState<string | null>(null);
    const [previews, setPreviews] = useState<Record<string, LinkPreview | "loading">>({});
    const [saves, setSaves] = useState<Record<string, SaveState>>({});
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState("");
    const [limitHit, setLimitHit] = useState(false);
    const [saveAgain, setSaveAgain] = useState(false);
    const [includeDuplicates, setIncludeDuplicates] = useState(false);
    const [dragOver, setDragOver] = useState(false);
    const boxRef = useRef<HTMLTextAreaElement>(null);
    const uploadRef = useRef<HTMLInputElement>(null);
    const importRef = useRef<HTMLInputElement>(null);
    const recorder = useRecorder((f) => setFiles((prev) => [...prev, f]));

    useEffect(() => setCols((prev) => (prev.length >= collections.length ? prev : collections)), [collections]);

    const addFiles = useCallback((list: FileList | File[] | null) => {
        if (!list?.length) return;
        const picked = Array.from(list).filter((f) => fileType(f) !== null);
        const skipped = list.length - picked.length;
        setFiles((prev) => [...prev, ...picked]);
        setMessage(skipped ? `${skipped} file${skipped === 1 ? "" : "s"} can't be saved (PDF, images, audio, or Notion / Markdown / bookmark exports work).` : "");
    }, []);

    // ── What the box holds right now
    const items: Item[] = useMemo(() => {
        const list: Item[] = [];
        const trimmed = text.trim();
        const urls = extractUrls(trimmed);
        const rest = urls.reduce((t, u) => t.split(u).join(" "), trimmed).replace(/[\s,;]+/g, "");
        if (urls.length && !rest) {
            urls.slice(0, MAX_LINKS).forEach((url) => list.push({ key: `l:${url}`, kind: "link", url, type: detectLinkType(url) }));
        } else if (trimmed) {
            list.push({ key: "note", kind: "note", text: trimmed });
        }
        const imports: File[] = [];
        files.forEach((file, i) => {
            const t = fileType(file);
            if (t === "import") imports.push(file);
            else if (t) list.push({ key: `f:${i}:${file.name}`, kind: "file", file, type: t });
        });
        if (imports.length) list.push({ key: `i:${imports.map((f) => f.name).join("|")}`, kind: "import", files: imports });
        return list;
    }, [text, files]);

    const links = useMemo(() => items.filter((i): i is Extract<Item, { kind: "link" }> => i.kind === "link"), [items]);
    const single = items.length === 1 ? items[0] : null;

    // ── Look up new links (debounced), so the preview shows while you decide
    const linkKey = links.map((l) => l.url).join("\n");
    useEffect(() => {
        const wanted = linkKey ? linkKey.split("\n") : [];
        const missing = wanted.filter((u) => !previews[u]);
        if (!missing.length) return;
        const controller = new AbortController();
        const timer = setTimeout(() => {
            setPreviews((prev) => ({ ...prev, ...Object.fromEntries(missing.map((u) => [u, "loading" as const])) }));
            previewLinks(missing, controller.signal)
                .then((list) => {
                    const byUrl = Object.fromEntries(list.map((p) => [p.url, p]));
                    setPreviews((prev) => ({ ...prev, ...Object.fromEntries(missing.map((u) => [u, byUrl[u] ?? { url: u, type: detectLinkType(u) }])) }));
                })
                .catch(() => {
                    if (controller.signal.aborted) return;
                    // No preview is fine: it can still be saved
                    setPreviews((prev) => ({ ...prev, ...Object.fromEntries(missing.map((u) => [u, { url: u, type: detectLinkType(u) }])) }));
                });
        }, 350);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
        // `previews` is read, not watched: a new answer mustn't trigger another lookup
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [linkKey]);

    useEffect(() => {
        setSaveAgain(false);
        setMessage("");
    }, [linkKey]);

    const close = useCallback(() => setIsAddContentOpen(false), [setIsAddContentOpen]);

    const previewOf = (item: Item) => (item.kind === "link" ? previews[item.url] : undefined);
    const isDuplicate = (item: Item) => {
        const p = previewOf(item);
        return Boolean(p && p !== "loading" && p.duplicate);
    };
    const hasError = (item: Item) => {
        const p = previewOf(item);
        return Boolean(p && p !== "loading" && p.error);
    };
    const duplicates = items.filter(isDuplicate).length;
    const toSave = items.filter((i) => !hasError(i) && saves[i.key]?.state !== "saved" && (single ? true : includeDuplicates || !isDuplicate(i)));

    // ── Saving
    const tagList = () => tags.split(",").map((t) => t.trim()).filter(Boolean);

    async function saveItem(item: Item, allowDuplicate: boolean) {
        const shared = { context: context.trim() || undefined, collectionId: collectionId ?? undefined };
        const named = single ? title.trim() || undefined : undefined;
        if (item.kind === "link") {
            await addMemory({ type: item.type, source_url: item.url, title: named, tags: single ? tagList() : [], allowDuplicate, ...shared });
        } else if (item.kind === "note") {
            await addMemory({ type: "note", note: item.text, title: named, tags: single ? tagList() : [], ...shared });
        } else if (item.kind === "file") {
            const form = new FormData();
            form.append("type", item.type);
            if (named) form.append("title", named);
            if (shared.context) form.append("context", shared.context);
            if (single) form.append("tags", tags);
            if (collectionId) form.append("collectionId", String(collectionId));
            form.append("file", item.file);
            await addMemory(form);
        } else {
            const result = await importFiles(item.files, collectionId ?? undefined);
            if (result.duplicates || result.overLimit) throw new SkipError(result.message);
        }
    }

    async function save() {
        if (saving || recorder.recording || !toSave.length) return;
        setSaving(true);
        setMessage("");
        setLimitHit(false);
        let savedAny = false;
        let allDone = true;
        for (const item of toSave) {
            setSaves((s) => ({ ...s, [item.key]: { state: "saving" } }));
            try {
                await saveItem(item, single ? saveAgain : includeDuplicates);
                savedAny = true;
                setSaves((s) => ({ ...s, [item.key]: { state: "saved" } }));
            } catch (err) {
                allDone = false;
                if (err instanceof SkipError) {
                    savedAny = true;
                    setSaves((s) => ({ ...s, [item.key]: { state: "skipped", message: err.message } }));
                    setMessage(err.message);
                } else if (axios.isAxiosError(err) && err.response?.status === 409) {
                    // Saved before, and the preview hadn't caught it
                    const p = previewOf(item);
                    if (item.kind === "link") setPreviews((prev) => ({ ...prev, [item.url]: { ...(p && p !== "loading" ? p : { url: item.url, type: item.type }), duplicate: { id: 0, title: err.response?.data?.message ?? "an earlier save" } } }));
                    setSaves((s) => {
                        const next = { ...s };
                        delete next[item.key];
                        return next;
                    });
                } else {
                    const msg = errorMessage(err, "Couldn't save this. Please try again.");
                    setSaves((s) => ({ ...s, [item.key]: { state: "failed", message: msg } }));
                    setMessage(msg);
                    // Over the plan's limit: the rest would fail the same way
                    if (axios.isAxiosError(err) && err.response?.status === 402) {
                        setLimitHit(true);
                        break;
                    }
                }
            }
        }
        setSaving(false);
        if (savedAny) onSaved();
        if (allDone && savedAny) close();
    }

    // ── Keyboard: ⌘/Ctrl+Enter saves, Esc closes
    const saveRef = useRef(save);
    saveRef.current = save;
    useEffect(() => {
        if (!isAddContentOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !recorder.recording) close();
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void saveRef.current();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [isAddContentOpen, close, recorder.recording]);

    // Focus the box on open
    useEffect(() => {
        if (isAddContentOpen) setTimeout(() => boxRef.current?.focus(), 60);
    }, [isAddContentOpen]);

    const pasteFromClipboard = async () => {
        try {
            const clip = await navigator.clipboard.readText();
            if (clip.trim()) setText((t) => (t.trim() ? `${t.trim()}\n${clip.trim()}` : clip.trim()));
            boxRef.current?.focus();
        } catch {
            setMessage("Your browser didn't allow reading the clipboard. Press ⌘V / Ctrl+V in the box instead.");
        }
    };

    const onBoxPaste = (e: React.ClipboardEvent) => {
        if (e.clipboardData.files.length) {
            e.preventDefault();
            addFiles(e.clipboardData.files);
        }
    };

    const onDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
        else {
            const dropped = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
            if (dropped.trim()) setText((t) => (t.trim() ? `${t.trim()}\n${dropped.trim()}` : dropped.trim()));
        }
    };

    const addCollection = async () => {
        const name = newCollection?.trim();
        if (!name) return setNewCollection(null);
        try {
            const created = await createCollection(name);
            setCols((c) => [created, ...c]);
            setCollectionId(created.id);
            setNewCollection(null);
        } catch (err) {
            setMessage(errorMessage(err, "Couldn't create that collection."));
        }
    };

    const removeItem = (item: Item) => {
        if (item.kind === "link") setText((t) => t.split(item.url).join("").replace(/\n{2,}/g, "\n").trim());
        else if (item.kind === "note") setText("");
        else if (item.kind === "file") setFiles((f) => f.filter((x) => x !== item.file));
        else setFiles((f) => f.filter((x) => !item.files.includes(x)));
    };

    if (!isAddContentOpen) return null;
    const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

    // ── Labels
    const empty = items.length === 0 && !recorder.recording;
    const singleDuplicate = single && isDuplicate(single) ? (previewOf(single) as LinkPreview).duplicate : null;
    const singleError = single && hasError(single) ? (previewOf(single) as LinkPreview).error : null;
    let saveLabel = "Save";
    if (single?.kind === "link") saveLabel = singleDuplicate ? "Save again" : SAVE_LINK_LABEL[single.type];
    else if (single?.kind === "note") saveLabel = "Save note";
    else if (single?.kind === "file") saveLabel = single.type === "pdf" ? "Save PDF" : single.type === "image" ? "Save image" : "Save voice note";
    else if (single?.kind === "import") saveLabel = "Import";
    else if (items.length > 1) saveLabel = `Save ${toSave.length}`;
    const textRows = writing ? 9 : single?.kind === "note" ? Math.min(9, Math.max(3, text.split("\n").length + 1)) : links.length > 1 ? Math.min(5, links.length + 1) : 2;

    return (
        <div
            className="fixed inset-0 z-[9999] flex items-end justify-center bg-on-surface/25 px-0 backdrop-blur-sm sm:items-center sm:px-4"
            onMouseDown={(e) => e.target === e.currentTarget && !saving && close()}
        >
            <motion.div
                role="dialog"
                aria-modal="true"
                aria-label="Save to your brain"
                initial={{ opacity: 0, scale: 0.97, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                }}
                onDragLeave={(e) => e.currentTarget.contains(e.relatedTarget as Node) || setDragOver(false)}
                onDrop={onDrop}
                className="relative flex max-h-[92svh] w-full max-w-[560px] flex-col overflow-hidden rounded-t-[22px] border border-outline-variant bg-surface-container-lowest shadow-[0_30px_60px_-30px_rgba(60,35,20,0.55)] sm:rounded-[22px]"
            >
                {/* Header */}
                <div className="flex items-center justify-between px-5 pt-4 sm:px-6 sm:pt-5">
                    <h2 className="font-headline text-[19px] font-semibold text-on-surface">{items.length > 1 ? `Save ${items.length} items` : "Save to your brain"}</h2>
                    <button type="button" onClick={close} title="Close (Esc)" className="grid size-8 place-items-center rounded-full bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface cursor-pointer">
                        <X className="size-4" />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto px-5 pt-3 pb-4 sm:px-6">
                    {/* The one box */}
                    <div
                        className={`relative rounded-2xl border-[1.5px] px-4 pt-3.5 pb-3 transition-[border-color,background-color,box-shadow] ${dragOver
                            ? "border-primary bg-primary/5 shadow-[0_0_0_4px_rgb(180_71_43/0.1)]"
                            : empty
                                ? "border-dashed border-outline-variant bg-surface-container-low focus-within:border-solid focus-within:border-primary/45 focus-within:bg-white"
                                : "border-primary/40 bg-white shadow-[0_0_0_4px_rgb(180_71_43/0.07)]"
                            }`}
                    >
                        <textarea
                            ref={boxRef}
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                            onPaste={onBoxPaste}
                            rows={textRows}
                            placeholder={writing ? "Write a note… Markdown works." : "Paste a link, drop a file, or write a note…"}
                            aria-label="Paste a link, drop a file, or write a note"
                            className="block w-full resize-none bg-transparent text-[15px] leading-relaxed text-on-surface placeholder:text-on-surface-variant/75 focus:outline-none"
                        />

                        {empty && !writing && (
                            <div className="mt-2 flex flex-wrap gap-1.5" aria-hidden="true">
                                {SOURCES.map((s) => (
                                    <span key={s.label} className="inline-flex items-center gap-1 rounded-full bg-surface-container px-2 py-[3px] text-[11px] text-on-surface-variant">
                                        {s.logo ? <BrandLogo name={s.logo} color={BRAND_COLORS[s.logo]} className="size-3" /> : s.icon && <s.icon className="size-3" />}
                                        {s.label}
                                    </span>
                                ))}
                            </div>
                        )}

                        {single && <div className="mt-1"><DetectedChip item={single} /></div>}
                        {single?.kind === "link" && <LinkCard item={single} preview={previews[single.url]} />}
                        {single?.kind === "file" && <FileCard item={single} />}
                        {single?.kind === "import" && <ItemRow item={single} />}

                        {dragOver && (
                            <div className="pointer-events-none absolute inset-0 grid place-items-center rounded-2xl bg-primary/5 text-sm font-semibold text-primary">
                                Drop to save
                            </div>
                        )}
                    </div>

                    {/* Many at once */}
                    {items.length > 1 && (
                        <div className="mt-3 rounded-2xl border border-outline-variant px-3 py-1">
                            {items.map((item) => (
                                <ItemRow key={item.key} item={item} preview={previewOf(item)} save={saves[item.key]} onRemove={saving ? undefined : () => removeItem(item)} />
                            ))}
                        </div>
                    )}

                    {singleDuplicate && (
                        <p className="mt-2.5 flex items-start gap-1.5 text-[12.5px] text-amber-800">
                            <AlertCircle className="mt-px size-3.5 flex-none" />
                            <span>
                                Already in your library{singleDuplicate.title ? <> as <b className="font-semibold">“{singleDuplicate.title}”</b></> : null}.{" "}
                                <button type="button" onClick={() => setSaveAgain((v) => !v)} className="font-semibold underline underline-offset-2 cursor-pointer">
                                    {saveAgain ? "Don't save it twice" : "Save it again anyway"}
                                </button>
                            </span>
                        </p>
                    )}
                    {singleError && <p className="mt-2.5 flex items-center gap-1.5 text-[12.5px] text-error"><AlertCircle className="size-3.5 flex-none" />{singleError}</p>}

                    {/* Quick actions */}
                    {empty && (
                        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                            <ActionButton icon={<Upload className="size-5" />} label="Upload" hint="PDF, image, audio" onClick={() => uploadRef.current?.click()} />
                            <ActionButton icon={<Mic className="size-5" />} label="Record" hint="a voice note" onClick={recorder.start} />
                            <ActionButton icon={<PenLine className="size-5" />} label="Write" hint="a longer note" onClick={() => { setWriting(true); boxRef.current?.focus(); }} />
                            <ActionButton icon={<FolderInput className="size-5" />} label="Import" hint="Notion, bookmarks" onClick={() => importRef.current?.click()} />
                        </div>
                    )}
                    {recorder.recording && (
                        <div className="mt-3 flex items-center gap-3 rounded-2xl border border-error/30 bg-error/5 px-4 py-3">
                            <span className="size-2.5 animate-pulse rounded-full bg-error" />
                            <span className="flex-1 text-[13.5px] font-medium text-on-surface">Recording · {Math.floor(recorder.seconds / 60)}:{String(recorder.seconds % 60).padStart(2, "0")}</span>
                            <button type="button" onClick={recorder.stop} className="flex items-center gap-1.5 rounded-full bg-error px-3.5 py-1.5 text-[13px] font-semibold text-white cursor-pointer">
                                <Square className="size-3 fill-current" /> Stop
                            </button>
                        </div>
                    )}
                    {recorder.error && <p className="mt-2 text-[12.5px] text-error">{recorder.error}</p>}
                    {empty && typeof navigator !== "undefined" && "clipboard" in navigator && (
                        <button type="button" onClick={pasteFromClipboard} className="mt-3 flex w-full items-center gap-3 rounded-2xl border border-[#f0d6cb] bg-[#fbefe9] px-3 py-2.5 text-left cursor-pointer hover:bg-[#f9e7df]">
                            <span className="grid size-8 flex-none place-items-center rounded-[10px] bg-white text-primary"><ClipboardPaste className="size-4" /></span>
                            <span className="min-w-0 flex-1 text-[13px]"><b className="font-semibold">Paste what you copied</b><span className="block text-[12px] text-on-surface-variant">A link, several links, or some text</span></span>
                            <span className="rounded-full bg-primary px-3 py-1.5 text-[12.5px] font-semibold text-white">Paste</span>
                        </button>
                    )}

                    {/* Details: optional, never in the way */}
                    {items.length > 0 && (
                        <div className="mt-3 grid gap-2.5">
                            {single && single.kind !== "import" && (
                                <input
                                    value={context}
                                    onChange={(e) => setContext(e.target.value)}
                                    placeholder="✎  Why are you saving this? (optional)"
                                    className="w-full rounded-xl border border-outline-variant bg-white px-3.5 py-2.5 text-[13.5px] text-on-surface placeholder:text-on-surface-variant/80 focus:border-primary/50 focus:outline-none"
                                />
                            )}
                            {single && single.kind !== "import" && (
                                showMore ? (
                                    <div className="grid gap-2 sm:grid-cols-2">
                                        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Name (Brainly names it if empty)" className="rounded-xl border border-outline-variant bg-white px-3.5 py-2 text-[13px] focus:border-primary/50 focus:outline-none" />
                                        <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Tags, comma separated (AI adds more)" className="rounded-xl border border-outline-variant bg-white px-3.5 py-2 text-[13px] focus:border-primary/50 focus:outline-none" />
                                    </div>
                                ) : (
                                    <button type="button" onClick={() => setShowMore(true)} className="w-fit text-[12.5px] font-medium text-on-surface-variant underline-offset-2 hover:text-on-surface hover:underline cursor-pointer">
                                        + Name it or add tags
                                    </button>
                                )
                            )}
                            {(cols.length > 0 || newCollection !== null) && (
                                <div>
                                    <p className="mb-1.5 text-[10px] font-bold tracking-[0.14em] text-on-surface-variant uppercase">{items.length > 1 ? "Add all to collection" : "Add to collection"}</p>
                                    <div className="flex flex-wrap gap-1.5">
                                        {cols.slice(0, 8).map((c) => {
                                            const on = collectionId === c.id;
                                            return (
                                                <button
                                                    key={c.id}
                                                    type="button"
                                                    onClick={() => setCollectionId(on ? null : c.id)}
                                                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px] transition-colors cursor-pointer ${on ? "border-on-surface bg-on-surface text-white" : "border-outline-variant bg-white text-on-surface hover:border-on-surface/40"}`}
                                                >
                                                    {on ? <Check className="size-3" /> : <span className="size-2 rounded-full" style={{ background: collectionColor(c.id) }} />}
                                                    {c.name}
                                                </button>
                                            );
                                        })}
                                        {newCollection === null ? (
                                            <button type="button" onClick={() => setNewCollection("")} className="inline-flex items-center gap-1 rounded-full border border-dashed border-outline-variant px-2.5 py-1 text-[12.5px] text-on-surface-variant hover:text-on-surface cursor-pointer">
                                                <Plus className="size-3" /> New
                                            </button>
                                        ) : (
                                            <input
                                                autoFocus
                                                value={newCollection}
                                                onChange={(e) => setNewCollection(e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter") {
                                                        e.preventDefault();
                                                        void addCollection();
                                                    }
                                                    if (e.key === "Escape") {
                                                        e.stopPropagation();
                                                        setNewCollection(null);
                                                    }
                                                }}
                                                onBlur={() => void addCollection()}
                                                placeholder="Collection name ↵"
                                                className="w-40 rounded-full border border-primary/50 bg-white px-2.5 py-1 text-[12.5px] focus:outline-none"
                                            />
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {message && (
                        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-error">
                            {message}
                            {limitHit && (
                                <Link href="/plans" onClick={close} className="font-medium text-on-surface underline underline-offset-2 hover:no-underline">
                                    See plans
                                </Link>
                            )}
                        </p>
                    )}
                </div>

                {/* Footer */}
                <div className="flex items-center justify-between gap-3 border-t border-surface-container-high bg-surface-container-low px-5 py-3 sm:px-6">
                    {items.length > 1 && duplicates > 0 ? (
                        <label className="flex min-w-0 items-center gap-1.5 text-[12px] text-on-surface-variant cursor-pointer">
                            <input type="checkbox" checked={includeDuplicates} onChange={(e) => setIncludeDuplicates(e.target.checked)} className="accent-primary" />
                            {includeDuplicates ? `Saving ${duplicates} again` : `${duplicates} already saved will be skipped`}
                        </label>
                    ) : (
                        <span className="hidden min-w-0 items-center gap-1.5 text-[12px] text-on-surface-variant sm:flex">
                            <Kbd>{isMac ? "⌘" : "Ctrl"}</Kbd><Kbd>↵</Kbd> to save · <Kbd>Esc</Kbd> to close
                        </span>
                    )}
                    <button
                        type="button"
                        onClick={() => void save()}
                        disabled={saving || recorder.recording || toSave.length === 0 || Boolean(single && (singleError || (singleDuplicate && !saveAgain)))}
                        className="ml-auto flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-[13.5px] font-semibold text-white transition-[transform,background-color] hover:bg-primary/90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                    >
                        {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                        {saving ? "Saving…" : saveLabel}
                    </button>
                </div>

                <input ref={uploadRef} type="file" multiple accept={UPLOAD_ACCEPT} className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
                <input ref={importRef} type="file" multiple accept={IMPORT_ACCEPT} className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
            </motion.div>
        </div>
    );
}

function Kbd({ children }: { children: React.ReactNode }) {
    return <span className="rounded-[5px] border border-outline-variant bg-surface-container-lowest px-1.5 py-px text-[11px]">{children}</span>;
}

function ActionButton({ icon, label, hint, onClick }: { icon: React.ReactNode; label: string; hint: string; onClick: () => void }) {
    return (
        <button type="button" onClick={onClick} className="grid justify-items-center gap-0.5 rounded-2xl border border-outline-variant bg-surface-container-lowest px-2 pt-3 pb-2.5 text-center transition-colors hover:border-primary/40 hover:bg-primary/[0.03] cursor-pointer">
            <span className="text-primary">{icon}</span>
            <span className="text-[12.5px] font-semibold text-on-surface">{label}</span>
            <span className="text-[10.5px] text-on-surface-variant">{hint}</span>
        </button>
    );
}
