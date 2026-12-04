import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, cx, type IconName } from "../../ui";
import s from "./kui.module.css";

export { s as kui };

/** Pruh postupu k jednému cieľu (hodnota / max). Jedna farba, stav je vždy aj číslom v okolí. */
export function Bar({ value, max, label, accent }: { value: number; max: number; label: string; accent?: boolean }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className={cx(s.bar, accent && s.barAccent)} role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)} aria-label={label}>
      <span className={s.barFill} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Notice({
  icon = "info",
  tone = "neutral",
  title,
  children,
  action,
  onClose,
  closeLabel,
}: {
  icon?: IconName;
  tone?: "neutral" | "amber" | "accent";
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
}) {
  return (
    <div className={cx(s.notice, tone === "amber" && s.noticeAmber, tone === "accent" && s.noticeAccent)} role="status">
      <span className={s.noticeIcon}>
        <Icon name={icon} size={18} />
      </span>
      <div className={s.noticeBody}>
        {title && <p className={s.noticeTitle}>{title}</p>}
        {children && <div className={s.noticeText}>{children}</div>}
        {action && <div className={s.noticeAction}>{action}</div>}
      </div>
      {onClose && (
        <button type="button" onClick={onClose} aria-label={closeLabel} style={{ background: "none", border: 0, padding: 8, margin: -8, color: "var(--text-3)", cursor: "pointer" }}>
          <Icon name="x" size={16} />
        </button>
      )}
    </div>
  );
}

export function SectionHead({ title, sub, action }: { title: ReactNode; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className={s.sectionHead}>
      <div>
        <h2 className={s.sectionTitle}>{title}</h2>
        {sub && <p className={s.sectionSub}>{sub}</p>}
      </div>
      {action}
    </div>
  );
}

/** Prepínač podstránok (odkazy) — Strava: jedálniček / denník / recepty, Správy: tréner / AI kouč. */
export function SegLinks({ items, active, label }: { items: { key: string; href: string; label: string }[]; active: string; label: string }) {
  return (
    <nav className={s.segLinks} aria-label={label}>
      {items.map((it) => (
        <Link key={it.key} href={it.href} className={cx(s.segLink, it.key === active && s.segOn)} aria-current={it.key === active ? "page" : undefined}>
          {it.label}
        </Link>
      ))}
    </nav>
  );
}

export const fmtNum = (n: number, locale: string, max = 1) => n.toLocaleString(locale, { maximumFractionDigits: max });
