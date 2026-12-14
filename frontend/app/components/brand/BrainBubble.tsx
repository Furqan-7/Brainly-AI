/**
 * Brainly's assistant mark: the logo's wave brain inside a speech bubble, with a rust dot.
 * Stands for "Brainly is answering" (chat replies, the Ask link) instead of a generic AI sparkle.
 *
 * The bubble takes the text colour (currentColor), so it follows its surroundings like an icon.
 * `thinking` sets the waves swaying and the dot pulsing while an answer is on its way
 * (see .brain-bubble-thinking in globals.css; off for people who prefer reduced motion).
 */
export function BrainBubble({ className, thinking = false, title }: { className?: string; thinking?: boolean; title?: string }) {
    const inner = "var(--color-surface-container-lowest)";
    return (
        <svg
            viewBox="0 0 32 32"
            className={`${className ?? ""} ${thinking ? "brain-bubble-thinking" : ""}`}
            role={title ? "img" : undefined}
            aria-label={title}
            aria-hidden={title ? undefined : true}
        >
            <path
                d="M8.5 4h15A5.5 5.5 0 0 1 29 9.5v10a5.5 5.5 0 0 1-5.5 5.5H13.2l-5.6 3.9c-.7.5-1.6 0-1.6-.8V24.6A5.5 5.5 0 0 1 3 19.5v-10A5.5 5.5 0 0 1 8.5 4Z"
                fill="currentColor"
            />
            <g fill="none" stroke={inner} strokeWidth={1.9} strokeLinecap="round">
                <path className="bb-wave" d="M11.2 9.2c1.68-1.17 3.12-1.17 4.8 0s3.12 1.17 4.8 0" />
                <path className="bb-wave" d="M8.2 14.5c1.82-1.56 3.38-1.56 5.2 0s3.38 1.56 5.2 0 3.38-1.56 5.2 0" />
                <path className="bb-wave" d="M11.2 19.8c1.68-1.17 3.12-1.17 4.8 0s3.12 1.17 4.8 0" />
            </g>
            <circle className="bb-dot" cx={25.2} cy={7.6} r={2.6} fill="var(--color-primary)" stroke={inner} strokeWidth={1.4} />
        </svg>
    );
}
