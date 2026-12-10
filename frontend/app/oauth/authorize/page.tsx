"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, Loader2, PlugZap, ShieldAlert, Sparkles } from "lucide-react";
import { approveOAuth, errorMessage, getOAuthClient, type OAuthRequest } from "@/app/services/api";
import { useAuth } from "@/app/hooks/useAuth";
import { AuthHeading, AuthLayout, FormError } from "@/app/components/auth/AuthLayout";

type State =
    | { step: "checking" }
    | { step: "ask"; name: string; redirectHost: string }
    | { step: "leaving"; name: string }
    | { step: "error"; message: string };

const CAN_DO = ["Search your saves and read them in full", "See what you saved recently", "Save new links and notes when you ask"];

/**
 * The consent screen AI assistants (Claude, ChatGPT, Cursor…) send people to when they connect
 * to Brainly's MCP server. Signed-out visitors go to sign-in first and come back here.
 */
function Consent() {
    const params = useSearchParams();
    const { me } = useAuth({ required: true });
    const [state, setState] = useState<State>({ step: "checking" });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    const request: OAuthRequest = {
        client_id: params.get("client_id") ?? "",
        redirect_uri: params.get("redirect_uri") ?? "",
        code_challenge: params.get("code_challenge") ?? "",
        code_challenge_method: params.get("code_challenge_method") ?? "",
        ...(params.has("state") ? { state: params.get("state") ?? "" } : {}),
    };
    const key = params.toString();

    useEffect(() => {
        if (!me) return;
        let cancelled = false;
        getOAuthClient(request)
            .then(({ name, redirectHost }) => !cancelled && setState({ step: "ask", name, redirectHost }))
            .catch((err) => !cancelled && setState({ step: "error", message: errorMessage(err, "This connection link didn't work. Try connecting again from the app.") }));
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the whole query string
    }, [me, key]);

    if (state.step === "checking" || !me) {
        return (
            <div className="grid gap-6">
                <span className="grid size-12 place-items-center rounded-2xl bg-tertiary-container text-primary"><Loader2 className="size-6 animate-spin" /></span>
                <AuthHeading eyebrow="Connect an app" title="One moment…">Checking the app that&apos;s asking.</AuthHeading>
            </div>
        );
    }

    if (state.step === "error") {
        return (
            <div className="grid gap-6">
                <span className="grid size-12 place-items-center rounded-2xl bg-tertiary-container text-primary"><ShieldAlert className="size-6" /></span>
                <AuthHeading eyebrow="Connect an app" title="That didn't work.">{state.message}</AuthHeading>
            </div>
        );
    }

    if (state.step === "leaving") {
        return (
            <div className="grid gap-6">
                <span className="grid size-12 place-items-center rounded-2xl bg-tertiary-container text-primary"><Check className="size-6" /></span>
                <AuthHeading eyebrow="Connected" title={`Back to ${state.name}…`}>You can close this tab if it doesn&apos;t switch on its own.</AuthHeading>
            </div>
        );
    }

    const { name, redirectHost } = state;

    const allow = async () => {
        setBusy(true);
        setError("");
        try {
            const redirect = await approveOAuth(request);
            setState({ step: "leaving", name });
            window.location.assign(redirect);
        } catch (err) {
            setError(errorMessage(err, "Couldn't connect. Please try again."));
            setBusy(false);
        }
    };

    const cancel = () => {
        // The address was checked against the app's registration, so it's safe to go back to
        const back = new URL(request.redirect_uri);
        back.searchParams.set("error", "access_denied");
        if (request.state !== undefined) back.searchParams.set("state", request.state);
        window.location.assign(back.toString());
    };

    // Connecting AI assistants is part of Pro
    if (me.plan.name !== "premium") {
        return (
            <div className="grid gap-7">
                <span className="grid size-12 place-items-center rounded-2xl bg-tertiary-container text-primary"><Sparkles className="size-6" /></span>
                <AuthHeading eyebrow="Connect an app" title={`Connecting ${name} is part of Pro.`}>
                    Upgrade to Pro, then connect {name} again and click <b className="font-medium text-on-surface">Allow</b>. Signed in as{" "}
                    <b className="font-medium text-on-surface">{me.user.email}</b>.
                </AuthHeading>
                <div className="grid grid-cols-2 gap-3">
                    <button
                        type="button"
                        onClick={cancel}
                        className="h-[52px] rounded-xl border border-outline-variant text-[15px] font-medium transition-colors hover:border-on-surface"
                    >
                        Not now
                    </button>
                    <Link
                        href="/plans"
                        className="flex h-[52px] items-center justify-center rounded-xl bg-primary-container text-[15px] font-medium text-white transition-colors hover:bg-black"
                    >
                        See plans
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <div className="grid gap-7">
            <span className="grid size-12 place-items-center rounded-2xl bg-tertiary-container text-primary"><PlugZap className="size-6" /></span>
            <AuthHeading eyebrow="Connect an app" title={`Let ${name} use your Brainly?`}>
                Signed in as <b className="font-medium text-on-surface">{me.user.email}</b>.
            </AuthHeading>

            <div className="grid gap-3 rounded-2xl border border-outline-variant bg-surface-container-lowest p-5">
                <p className="m-0 text-[13px] font-medium tracking-[0.04em] text-on-surface-variant uppercase">{name} will be able to</p>
                <ul className="m-0 grid list-none gap-2.5 p-0">
                    {CAN_DO.map((line) => (
                        <li key={line} className="flex items-start gap-2.5 text-[14.5px]">
                            <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                            {line}
                        </li>
                    ))}
                </ul>
                <p className="m-0 border-t border-outline-variant pt-3 text-[13px] text-on-surface-variant">
                    It can&apos;t change your account or delete anything. You&apos;ll go back to <b className="font-medium text-on-surface">{redirectHost}</b>, and you can disconnect it any time in Settings → Connected devices.
                </p>
            </div>

            {error && <FormError message={error} />}

            <div className="grid grid-cols-2 gap-3">
                <button
                    type="button"
                    onClick={cancel}
                    disabled={busy}
                    className="h-[52px] rounded-xl border border-outline-variant text-[15px] font-medium transition-colors hover:border-on-surface disabled:opacity-60"
                >
                    Cancel
                </button>
                <button
                    type="button"
                    onClick={allow}
                    disabled={busy}
                    className="flex h-[52px] items-center justify-center gap-2 rounded-xl bg-primary-container text-[15px] font-medium text-white transition-colors hover:bg-black disabled:opacity-70"
                >
                    {busy ? <Loader2 className="size-4 animate-spin" /> : "Allow"}
                </button>
            </div>
        </div>
    );
}

export default function AuthorizePage() {
    return (
        <AuthLayout
            art="/art/statue-tree.webp"
            artAlt="Collage of a marble head with an olive tree growing from it, in front of a coral sun"
            artSide="left"
            quote={{ title: "Your saves, wherever you think.", text: "Ask Claude or ChatGPT and they can look through what you've saved in Brainly." }}
        >
            <Suspense>
                <Consent />
            </Suspense>
        </AuthLayout>
    );
}
