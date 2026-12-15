"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, Check, Copy, Lock, Plus } from "lucide-react";
import { errorMessage, getDevices, getExtensionToken, signOutDevice } from "@/app/services/api";
import type { Device } from "@/app/types/memory";
import { AiAppLogo, appFromName, type AiApp } from "@/app/components/brand/aiApps";
import { SITE_URL } from "@/app/lib/site";
import { PageHeader, useShell } from "../AppShell";

type Choice = AiApp | "other";

const CHOICES: { key: Choice; name: string }[] = [
    { key: "claude", name: "Claude" },
    { key: "chatgpt", name: "ChatGPT" },
    { key: "cursor", name: "Cursor" },
    { key: "claudeCode", name: "Claude Code" },
    { key: "other", name: "Other apps" },
];

/** The MCP server's address on the site the user is on (the web app proxies /backend to the API). */
function useMcpUrl() {
    const origin = useSyncExternalStore(
        () => () => {},
        () => window.location.origin,
        () => SITE_URL
    );
    return `${origin}/backend/mcp`;
}

function AppIcon({ app, className = "size-5" }: { app: Choice; className?: string }) {
    return app === "other" ? <Plus className={`${className} text-on-surface-variant`} /> : <AiAppLogo app={app} className={className} />;
}

function CopyButton({ text, label = "Copy", dark = true }: { text: string | (() => Promise<string>); label?: string; dark?: boolean }) {
    const [state, setState] = useState<"idle" | "copied" | "error">("idle");
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(typeof text === "string" ? text : await text());
            setState("copied");
            setTimeout(() => setState("idle"), 2000);
        } catch {
            setState("error");
        }
    };
    return (
        <button
            type="button"
            onClick={copy}
            className={`flex h-8 flex-none items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition-colors ${dark ? "bg-primary-container text-white hover:bg-black" : "border border-outline-variant bg-surface-container-lowest hover:border-on-surface"}`}
        >
            {state === "copied" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {state === "copied" ? "Copied" : state === "error" ? "Couldn't copy" : label}
        </button>
    );
}

/** A value to paste somewhere else (an address, a command, a config file), with a copy button. */
function CopyBlock({ value, multiline = false }: { value: string; multiline?: boolean }) {
    return (
        <div className={`flex min-w-0 gap-2.5 rounded-xl border border-outline-variant/70 bg-surface-container py-1.5 pr-1.5 pl-3.5 ${multiline ? "items-start" : "items-center"}`}>
            <code className={`min-w-0 flex-1 font-[family-name:var(--font-geist-mono)] text-[13px] overflow-x-auto ${multiline ? "py-1.5 whitespace-pre" : "py-1 whitespace-nowrap"}`}>{value}</code>
            <CopyButton text={value} />
        </div>
    );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
    return (
        <li className="grid min-w-0 grid-cols-[28px_minmax(0,1fr)] gap-3">
            <span className="grid size-7 place-items-center rounded-full bg-on-surface text-[13px] font-bold text-surface">{n}</span>
            <div className="grid min-w-0 content-start gap-2 pt-0.5 text-[14.5px] leading-relaxed">{children}</div>
        </li>
    );
}

function Steps({ app, url }: { app: Choice; url: string }) {
    const b = (s: string) => <b className="font-semibold">{s}</b>;
    switch (app) {
        case "claude":
            return (
                <ol className="grid min-w-0 gap-5">
                    <Step n={1}>
                        <p>
                            In Claude, open {b("Customize → Connectors")} (on the web: claude.ai/customize/connectors). Click {b("Add")}, then {b("Add custom connector")}.
                        </p>
                    </Step>
                    <Step n={2}>
                        <p>Name it {b("Brainly")}, paste this address and click {b("Continue")}, then {b("Add")}:</p>
                        <CopyBlock value={url} />
                    </Step>
                    <Step n={3}>
                        <p>Click {b("Connect")}. Brainly opens: sign in and click {b("Allow")}. It then works in Claude on the web, desktop and phone.</p>
                    </Step>
                </ol>
            );
        case "chatgpt":
            return (
                <ol className="grid min-w-0 gap-5">
                    <Step n={1}>
                        <p>
                            In ChatGPT, open {b("Settings → Apps & Connectors → Advanced settings")} and turn on {b("Developer mode")}. It&apos;s on paid ChatGPT plans.
                        </p>
                    </Step>
                    <Step n={2}>
                        <p>Back in {b("Apps & Connectors")}, click {b("Create")}. Name it {b("Brainly")}, paste this address, choose {b("OAuth")} and create it:</p>
                        <CopyBlock value={url} />
                    </Step>
                    <Step n={3}>
                        <p>Brainly opens: sign in and click {b("Allow")}. In a chat, pick Brainly from {b("+ → More → Developer mode")} to use it.</p>
                    </Step>
                </ol>
            );
        case "cursor":
            return (
                <ol className="grid min-w-0 gap-5">
                    <Step n={1}>
                        <p>
                            In Cursor, open {b("Cursor Settings → Tools & MCP")} and click {b("New MCP server")}. That opens your mcp.json (~/.cursor/mcp.json).
                        </p>
                    </Step>
                    <Step n={2}>
                        <p>Add Brainly to it and save:</p>
                        <CopyBlock multiline value={JSON.stringify({ mcpServers: { brainly: { url } } }, null, 2)} />
                    </Step>
                    <Step n={3}>
                        <p>Cursor asks you to sign in to Brainly. Click it, sign in and click {b("Allow")}.</p>
                    </Step>
                </ol>
            );
        case "claudeCode":
            return (
                <ol className="grid min-w-0 gap-5">
                    <Step n={1}>
                        <p>Run this in your terminal:</p>
                        <CopyBlock value={`claude mcp add --transport http brainly ${url}`} />
                    </Step>
                    <Step n={2}>
                        <p>Start Claude Code, type {b("/mcp")}, pick {b("brainly")} and choose {b("Authenticate")}.</p>
                    </Step>
                    <Step n={3}>
                        <p>Brainly opens in your browser: sign in and click {b("Allow")}.</p>
                    </Step>
                </ol>
            );
        default:
            return (
                <ol className="grid min-w-0 gap-5">
                    <Step n={1}>
                        <p>Any app that supports MCP servers can connect. Add a remote (HTTP) MCP server with this address:</p>
                        <CopyBlock value={url} />
                    </Step>
                    <Step n={2}>
                        <p>If the app can sign in with OAuth, it opens Brainly: sign in and click {b("Allow")}.</p>
                    </Step>
                    <Step n={3}>
                        <p>
                            If it can only send a key, copy one and send it as the header {b("Authorization: Bearer <key>")}. Treat it like a password.
                        </p>
                        <div className="justify-self-start">
                            <CopyButton text={() => getExtensionToken("copy")} label="Copy a key" dark={false} />
                        </div>
                    </Step>
                </ol>
            );
    }
}

/** A small picture of where the address goes, for the apps with a form to fill in. */
function WhereToPaste({ app, url }: { app: Choice; url: string }) {
    if (app !== "claude" && app !== "chatgpt") return null;
    const claude = app === "claude";
    return (
        <figure className="overflow-hidden rounded-2xl border border-outline-variant/70 bg-white text-[12.5px] text-[#1f1f1f]">
            <figcaption className="flex h-7 items-center gap-1.5 bg-[#f4f1ee] px-2.5 text-[11px] text-[#7a746f]">
                <span className="size-2 rounded-full bg-[#dcd5cf]" />
                <span className="size-2 rounded-full bg-[#dcd5cf]" />
                <span className="size-2 rounded-full bg-[#dcd5cf]" />
                <span className="ml-1.5">{claude ? "Claude · Add custom connector" : "ChatGPT · Apps & Connectors · Create"}</span>
            </figcaption>
            <div className="grid gap-2 p-3.5">
                <span className="text-[11px] text-[#7a746f]">Name</span>
                <span className="rounded-lg border border-[#e3ded9] px-2.5 py-1.5">Brainly</span>
                <span className="text-[11px] text-[#7a746f]">{claude ? "Remote MCP server URL" : "MCP Server URL"}</span>
                <span className="truncate rounded-lg border-2 border-primary px-2.5 py-1.5 font-[family-name:var(--font-geist-mono)] text-[11px]">{url}</span>
                {!claude && (
                    <>
                        <span className="text-[11px] text-[#7a746f]">Authentication</span>
                        <span className="rounded-lg border border-[#e3ded9] px-2.5 py-1.5">OAuth</span>
                    </>
                )}
                <span className="justify-self-end rounded-lg bg-[#1e1e1e] px-3 py-1.5 font-semibold text-white">{claude ? "Continue" : "Create"}</span>
            </div>
        </figure>
    );
}

const TOOLS = [
    ["Search", "Finds saves by meaning, not only exact words"],
    ["Read", "Opens one save in full: text, transcript, your note"],
    ["Recent", "Lists what you saved lately"],
    ["Save", "Adds a link or a note right from the chat"],
] as const;

function ago(iso: string) {
    const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
    return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

/** AI assistants signed in to this account (they register as "<name> (AI assistant)"). */
function Connected() {
    const [devices, setDevices] = useState<Device[] | null>(null);
    const [error, setError] = useState("");

    const load = useCallback(() => {
        getDevices()
            .then((all) => setDevices(all.filter((d) => d.name.endsWith("(AI assistant)"))))
            .catch(() => setDevices((d) => d ?? []));
    }, []);

    // Check again when the user comes back from the AI app, so a new connection shows up by itself
    useEffect(() => {
        load();
        window.addEventListener("focus", load);
        return () => window.removeEventListener("focus", load);
    }, [load]);

    const disconnect = async (d: Device) => {
        setError("");
        try {
            await signOutDevice(d.id);
            setDevices((list) => list?.filter((x) => x.id !== d.id) ?? null);
        } catch (err) {
            setError(errorMessage(err, "Couldn't disconnect it. Try again."));
        }
    };

    return (
        <section className="grid gap-3">
            <h2 className="text-[12px] font-semibold tracking-[0.12em] text-on-surface-variant uppercase">Connected</h2>
            {devices === null ? (
                <div className="h-14 animate-pulse rounded-2xl bg-surface-container-high" />
            ) : devices.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-outline-variant px-4 py-3.5 text-[13.5px] leading-relaxed text-on-surface-variant">
                    Nothing connected yet. Once you click Allow, the app shows up here.
                </p>
            ) : (
                <ul className="grid gap-2">
                    {devices.map((d) => {
                        const app = appFromName(d.name);
                        return (
                            <li key={d.id} className="flex items-center gap-3 rounded-2xl bg-secondary-container px-3.5 py-3">
                                <span className="grid size-9 flex-none place-items-center rounded-xl bg-surface-container-lowest">
                                    <AppIcon app={app ?? "other"} className="size-5" />
                                </span>
                                <span className="grid min-w-0 flex-1">
                                    <span className="truncate text-[14px] font-semibold">{d.name.replace(/ \(AI assistant\)$/, "")}</span>
                                    <span className="text-[12.5px] text-on-surface-variant">
                                        Connected {ago(d.createdAt)} · used {ago(d.lastUsedAt)}
                                    </span>
                                </span>
                                <button type="button" onClick={() => disconnect(d)} className="flex-none text-[13px] text-on-surface-variant underline underline-offset-4 hover:text-on-surface">
                                    Disconnect
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
            {error && <p className="text-[12.5px] text-error">{error}</p>}
        </section>
    );
}

/**
 * How to connect Claude, ChatGPT, Cursor, Claude Code and other MCP apps to Brainly, so they can
 * search and save to the user's brain. Connecting is part of Pro: Free users see the steps and an
 * upgrade note (the sign-in page asks them to upgrade too).
 */
export default function ConnectAiPage() {
    const { me } = useShell();
    const url = useMcpUrl();
    const [app, setApp] = useState<Choice>("claude");
    const name = CHOICES.find((c) => c.key === app)!.name;
    const pro = me?.plan.name === "premium";

    return (
        <div className="grid gap-8">
            <PageHeader eyebrow="Connect AI" title={<>Ask Claude and ChatGPT about everything you saved.</>}>
                Connect once, then ask in the app you already use: &ldquo;what was that pasta recipe I saved?&rdquo; Brainly answers from your saves, with links.
                They only see your saves, nothing else in your account.
            </PageHeader>

            {me && !pro && (
                <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-tertiary-container px-4 py-3.5">
                    <Lock className="size-4 flex-none text-primary" />
                    <p className="min-w-0 flex-1 text-[14px]">Connecting AI apps is part of Pro. You can read how it works now.</p>
                    <Link href="/plans" className="flex items-center gap-1.5 rounded-lg bg-primary-container px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-black">
                        See plans <ArrowRight className="size-3.5" />
                    </Link>
                </div>
            )}

            <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-10">
                <div className="grid content-start gap-5">
                    <div role="tablist" aria-label="App to connect" className="flex flex-wrap gap-2">
                        {CHOICES.map((c) => {
                            const on = c.key === app;
                            return (
                                <button
                                    key={c.key}
                                    type="button"
                                    role="tab"
                                    aria-selected={on}
                                    onClick={() => setApp(c.key)}
                                    className={`flex h-11 items-center gap-2.5 rounded-xl border bg-surface-container-lowest pr-4 pl-2 text-[14.5px] font-semibold transition-shadow ${on ? "border-on-surface shadow-[0_0_0_1px_var(--color-on-surface)]" : "border-outline-variant hover:border-on-surface/50"}`}
                                >
                                    <span className="grid size-7 place-items-center rounded-lg bg-surface-container">
                                        <AppIcon app={c.key} className="size-[18px]" />
                                    </span>
                                    {c.name}
                                </button>
                            );
                        })}
                    </div>

                    <motion.div
                        key={app}
                        role="tabpanel"
                        aria-label={`Connect ${name}`}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="grid min-w-0 gap-5 rounded-[20px] border border-outline-variant/70 bg-surface-container-lowest p-5 md:p-6"
                    >
                        <div className="flex items-center gap-3">
                            <span className="grid size-10 place-items-center rounded-xl bg-surface-container">
                                <AppIcon app={app} className="size-6" />
                            </span>
                            <p className="font-headline text-[22px]">Connect {name}</p>
                        </div>
                        <Steps app={app} url={url} />
                    </motion.div>
                </div>

                <aside className="grid content-start gap-5">
                    <Connected />
                    <WhereToPaste app={app} url={url} />
                    <section className="grid gap-3">
                        <h2 className="text-[12px] font-semibold tracking-[0.12em] text-on-surface-variant uppercase">What it can do</h2>
                        <div className="grid grid-cols-2 gap-2">
                            {TOOLS.map(([title, text]) => (
                                <div key={title} className="grid gap-1 rounded-2xl bg-surface-container p-3">
                                    <span className="text-[13.5px] font-semibold">{title}</span>
                                    <span className="text-[12.5px] leading-snug text-on-surface-variant">{text}</span>
                                </div>
                            ))}
                        </div>
                    </section>
                </aside>
            </div>
        </div>
    );
}
