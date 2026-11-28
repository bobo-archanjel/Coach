import type { ReactNode } from "react";
import type { SocialKind } from "@/lib/publicPage/socials";
import styles from "../site.module.css";

/* Spoločné kúsky sekcií verejnej stránky: ikonky a obal sekcie (pás na celú šírku + stredový obsah). */

const ICON = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

/** Fajka (body cenníka). */
export function CheckIcon() {
  return (
    <svg {...ICON} width={14} height={14} strokeWidth={2.6}>
      <path d="m5 12.6 4.4 4.4L19 7.4" />
    </svg>
  );
}

/** Hviezdička v štítku „Najobľúbenejšia“ (plná). */
export function StarIcon() {
  return (
    <svg {...ICON} width={13} height={13} fill="currentColor" stroke="none">
      <path d="M12 2.8l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 16.8l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />
    </svg>
  );
}

/** Činka — štítok so špecializáciou pri fotke v hrdinovi. */
export function DumbbellIcon() {
  return (
    <svg {...ICON} strokeWidth={2}>
      <path d="M6.5 7.5v9M3.5 10v4M17.5 7.5v9M20.5 10v4M6.5 12h11" />
    </svg>
  );
}

/** Jednofarebné ikonky sietí (currentColor) — vlastné jednoduché tvary, nie logá v pôvodných farbách. */
export function SocialIcon({ kind }: { kind: SocialKind }) {
  const p = { ...ICON, width: 20, height: 20 };
  switch (kind) {
    case "instagram":
      return (
        <svg {...p}>
          <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.3" cy="6.7" r="1.1" fill="currentColor" stroke="none" />
        </svg>
      );
    case "facebook":
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="9" />
          <path d="M15.4 8.1h-1.7a2.3 2.3 0 0 0-2.3 2.3V21M9 13.1h5.6" />
        </svg>
      );
    case "tiktok":
      return (
        <svg {...p}>
          <path d="M13.6 3.5v11.3a3.8 3.8 0 1 1-3.8-3.8" />
          <path d="M13.6 3.5a4.8 4.8 0 0 0 4.8 4.8" />
        </svg>
      );
    case "youtube":
      return (
        <svg {...p}>
          <rect x="2.5" y="5.5" width="19" height="13" rx="4" />
          <path d="m10.2 9.2 4.8 2.8-4.8 2.8z" fill="currentColor" />
        </svg>
      );
    case "web":
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c2.6 2.7 3.9 5.7 3.9 9S14.6 18.3 12 21c-2.6-2.7-3.9-5.7-3.9-9S9.4 5.7 12 3Z" />
        </svg>
      );
  }
}

export function PinIcon() {
  return (
    <svg {...ICON}>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.4" />
    </svg>
  );
}

export function GlobeIcon() {
  return (
    <svg {...ICON}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.6 2.7 3.9 5.7 3.9 9S14.6 18.3 12 21c-2.6-2.7-3.9-5.7-3.9-9S9.4 5.7 12 3Z" />
    </svg>
  );
}

export function ArrowIcon() {
  return (
    <svg {...ICON} strokeWidth={2}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

/** Obal sekcie: pás (data-band = striedanie pozadí), kotva, nadpis s drobným popiskom nad ním (a voliteľným úvodom pod ním)
 *  a obsah v kontajneri. */
export function Section({
  id,
  title,
  eyebrow,
  lead,
  variant,
  band,
  kind,
  children,
}: {
  id: string;
  title?: string;
  eyebrow?: string;
  /** krátky úvodný text pod nadpisom (zatiaľ cenník) */
  lead?: string;
  variant: string;
  band: "base" | "alt";
  kind: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={styles.section} aria-labelledby={`h-${kind}`} data-kind={kind} data-variant={variant} data-band={band}>
      <div className={styles.container}>
        {title !== undefined && eyebrow !== undefined && <SectionHead kind={kind} title={title} eyebrow={eyebrow} lead={lead} />}
        {children}
      </div>
    </section>
  );
}

export function SectionHead({ kind, title, eyebrow, lead }: { kind: string; title: string; eyebrow: string; lead?: string }) {
  return (
    <div className={styles.head}>
      <p className={styles.eyebrow}>{eyebrow}</p>
      <h2 id={`h-${kind}`} className={styles.h2}>
        {title}
      </h2>
      {lead && <p className={styles.headLead}>{lead}</p>}
    </div>
  );
}

/** Prvé písmeno mena do kolieska pri referencii (len ozdoba). */
export function initial(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? "";
}
