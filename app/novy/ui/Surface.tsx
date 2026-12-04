import type { CSSProperties, ElementType, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { cx } from "./cx";
import s from "./ui.module.css";

export function Card({ as: Tag = "div", pad = 20, className, children, ...rest }: { as?: ElementType; pad?: 0 | 16 | 20; className?: string; children?: ReactNode } & Record<string, unknown>) {
  return (
    <Tag {...rest} className={cx(s.card, pad === 16 && s.pad16, pad === 20 && s.pad20, className)}>
      {children}
    </Tag>
  );
}

/**
 * Šikmé značky — podpis FitPilotu. Len pre série a počty postupu a využitie tarify.
 * `fill` = natiahne značky na šírku rodiča (denný postup), `size="sm"` = užšie (tabuľky, tarifa).
 */
export function Ticks({ total, done, size = "md", fill, label }: { total: number; done: number; size?: "md" | "sm"; fill?: boolean; label?: string }) {
  const d = Math.max(0, Math.min(total, done));
  return (
    <span className={cx(s.ticks, size === "sm" && s.ticksSm, fill && s.ticksFill)} role="img" aria-label={label ?? `${d} / ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={cx(s.tick, i < d && s.tickOn)} />
      ))}
    </span>
  );
}

export type Tone = "neutral" | "accent" | "amber" | "moss";

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx(s.badge, tone !== "neutral" && s[`tone_${tone}`])}>{children}</span>;
}

export function StatusDot({ tone = "neutral" }: { tone?: Tone }) {
  return <span className={cx(s.dot, tone !== "neutral" && s[`tone_${tone}`])} aria-hidden="true" />;
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "";
  return (first + last).toUpperCase();
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  return (
    <span className={s.avatar} style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} aria-hidden="true">
      {initialsOf(name)}
    </span>
  );
}

export function Skeleton({ width = "100%", height = 16, style }: { width?: number | string; height?: number | string; style?: CSSProperties }) {
  return <span className={s.skeleton} style={{ width, height, ...style }} aria-hidden="true" />;
}

export function EmptyState({ icon = "info", title, text, action }: { icon?: IconName; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className={s.empty}>
      <span className={s.emptyIcon}>
        <Icon name={icon} size={20} />
      </span>
      <p className={s.emptyTitle}>{title}</p>
      {text && <p className={s.emptyText}>{text}</p>}
      {action && <div className={s.emptyAction}>{action}</div>}
    </div>
  );
}
