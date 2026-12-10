import { createElement, type ComponentType } from "react";
import { FileText, Globe, Image, Mic, StickyNote } from "lucide-react";
import type { MemoryType } from "../../types/memory";
import { BrandLogo, siteLogo, type LogoName } from "../brand/logos";

/** A type's icon: a Lucide icon, or a brand logo that takes the same props. */
export type TypeIcon = ComponentType<{ className?: string; size?: number | string; strokeWidth?: number | string }>;

const logoCache = new Map<LogoName, TypeIcon>();

/** The brand's real logo as an icon component, coloured by the surrounding text colour. */
export function brandIcon(name: LogoName): TypeIcon {
    let icon = logoCache.get(name);
    if (!icon) {
        const Logo: TypeIcon = ({ className, size }) => createElement(BrandLogo, { name, className, size });
        Logo.displayName = `${name}Logo`;
        icon = Logo;
        logoCache.set(name, icon);
    }
    return icon;
}

/**
 * Display label, icon and accent colour for each memory type — shared by cards, sources and filters.
 * `chip` is the background of the small square icon in a card's source line.
 */
export const TYPE_META: Record<MemoryType, { label: string; plural: string; icon: TypeIcon; color: string; chip: string; brand?: LogoName }> = {
    url: { label: "Web Page", plural: "Web Pages", icon: Globe, color: "text-primary", chip: "bg-on-surface-variant" },
    youtube: { label: "YouTube", plural: "YouTube", icon: brandIcon("YouTube"), color: "text-[#FF0000]", chip: "bg-[#FF0000]", brand: "YouTube" },
    reel: { label: "Instagram Reel", plural: "Reels", icon: brandIcon("Instagram"), color: "text-[#E4405F]", chip: "bg-gradient-to-br from-[#f58529] via-[#dd2a7b] to-[#8134af]", brand: "Instagram" },
    tiktok: { label: "TikTok", plural: "TikToks", icon: brandIcon("TikTok"), color: "text-on-surface", chip: "bg-on-surface", brand: "TikTok" },
    tweet: { label: "Tweet", plural: "Tweets", icon: brandIcon("X"), color: "text-on-surface", chip: "bg-on-surface", brand: "X" },
    pdf: { label: "PDF", plural: "Documents", icon: FileText, color: "text-orange-600", chip: "bg-[#c2551f]" },
    image: { label: "Image", plural: "Images", icon: Image, color: "text-emerald-600", chip: "bg-emerald-600" },
    note: { label: "Note", plural: "Notes", icon: StickyNote, color: "text-yellow-600", chip: "bg-secondary" },
    audio: { label: "Voice Note", plural: "Voice Notes", icon: Mic, color: "text-violet-600", chip: "bg-primary" },
};

export const ALL_TYPES = Object.keys(TYPE_META) as MemoryType[];

/**
 * The logo to show for one memory: the platform's own logo for videos, reels and tweets, the
 * site's logo for links from sites we know (Reddit, GitHub, Medium…), otherwise the type's icon.
 */
export function memoryIcon(type: MemoryType | string, sourceUrl?: string | null): { Icon: TypeIcon; color: string; brand: LogoName | null } {
    const meta = TYPE_META[type as MemoryType] ?? TYPE_META.note;
    const brand = meta.brand ?? (type === "url" ? siteLogo(sourceUrl) : null);
    if (!brand) return { Icon: meta.icon, color: meta.color, brand: null };
    return { Icon: brandIcon(brand), color: BRAND_TEXT[brand] ?? meta.color, brand };
}

/** Text colour classes per brand (written out so Tailwind sees them). */
const BRAND_TEXT: Partial<Record<LogoName, string>> = {
    YouTube: "text-[#FF0000]",
    Instagram: "text-[#E4405F]",
    TikTok: "text-on-surface",
    X: "text-on-surface",
    Reddit: "text-[#FF4500]",
    HackerNews: "text-[#F0652F]",
    GitHub: "text-on-surface",
    Medium: "text-on-surface",
    Substack: "text-[#FF6719]",
    Threads: "text-on-surface",
    Pinterest: "text-[#BD081C]",
    Spotify: "text-[#1ED760]",
    Facebook: "text-[#0866FF]",
    LinkedIn: "text-[#0A66C2]",
    Notion: "text-on-surface",
    GoogleDocs: "text-[#4285F4]",
};

