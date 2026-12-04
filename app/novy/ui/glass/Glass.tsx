"use client";

import { createElement, useEffect, useRef, type ButtonHTMLAttributes, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";
import { cx } from "../cx";
import { attachRefraction } from "./refraction";
import s from "./glass.module.css";

type GlassTag = "div" | "nav" | "header" | "section" | "aside" | "button";

export type GlassProps = HTMLAttributes<HTMLElement> & {
  as?: GlassTag;
  /** polomer rohov v px (musí sedieť s tvarom — z neho sa počíta okraj lomu); predvolene 28 */
  radius?: number;
  /** ľahší (priehľadnejší) povrch — len pre ikonové ovládače bez textu */
  lite?: boolean;
  /** skutočný lom na okraji (len Chromium, inde blur). Drahé — predvolene VYPNUTÉ; zapína sa len na
   *  spodnej záložkovej lište klienta a hornej lište trénera. */
  refract?: boolean;
  /** sila lomu 0–2 */
  strength?: number;
  children?: ReactNode;
};

/**
 * Liquid Glass povrch pre plávajúcu vrstvu (lišty, ovládače). Nikdy nie pre obsah — karty,
 * zoznamy a formuláre ostávajú pevné. Max. 2–3 sklá na obrazovke, sklo nikdy na skle.
 * Fallbacky: bez podpory = blur; znížená priehľadnosť / vyšší kontrast = pevný povrch (CSS).
 */
export function Glass({ as = "div", radius = 28, lite, refract = false, strength = 1, className, style, children, ...rest }: GlassProps) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !refract) return;
    return attachRefraction(el, { strength, blur: lite ? 6 : 8 });
  }, [refract, strength, lite, radius]);

  const merged: CSSProperties = { borderRadius: radius, ...style };
  return createElement(as, { ...rest, ref, className: cx(s.glass, lite && s.lite, className), style: merged }, children);
}

/**
 * Plávajúca lišta s nástrojmi (napr. „Uložiť / Publikovať“, časovač tréningu). `placement`:
 * "bottom" / "top" = lepí sa na okraj pri posune (sticky), "inline" = bez lepenia.
 * `offset` = vzdialenosť od okraja (px), napr. 88 nad spodnou záložkovou lištou.
 * Ľavý obsah ide ako `children`, akcie vpravo ako `actions`.
 */
export function GlassBar({
  placement = "bottom",
  offset,
  label,
  actions,
  children,
  className,
  style,
}: {
  placement?: "bottom" | "top" | "inline";
  offset?: number;
  label: string;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const vars = offset !== undefined ? ({ "--glass-offset": `${offset}px` } as CSSProperties) : undefined;
  return (
    <Glass role="toolbar" aria-label={label} radius={28} className={cx(s.bar, placement === "bottom" && s.barBottom, placement === "top" && s.barTop, className)} style={{ ...vars, ...style }}>
      {children}
      {actions && <div className={s.barEnd}>{actions}</div>}
    </Glass>
  );
}

/** Okrúhle ikonové tlačidlo na skle (44 px). Vždy dodaj aria-label. */
export function GlassButton({ className, type = "button", children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { "aria-label": string }) {
  return (
    <Glass as="button" lite radius={22} className={cx(s.gbtn, className)} {...(rest as HTMLAttributes<HTMLElement>)} {...({ type } as object)}>
      {children}
    </Glass>
  );
}

/**
 * Malá sklenená značka na fotke (čas prípravy, kcal, počet) — sklo má zmysel práve tu, lebo pod ním
 * je obrázok. Bez lomu (len blur). Text používa --glass-ink-2/--text, takže drží kontrast ≥ 4.5:1.
 */
export function GlassBadge({ className, children, ...rest }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span {...rest} className={cx(s.gbadge, className)}>
      {children}
    </span>
  );
}
