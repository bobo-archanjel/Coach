"use client";

import { useRef, type KeyboardEvent } from "react";
import { cx } from "./cx";
import { StickyGlass } from "./Sticky";
import s from "./ui.module.css";

export type TabItem<V extends string> = { value: V; label: string; count?: number };

/** Záložky (`line`) alebo segmentový prepínač (`segmented`). Šípky ←/→ menia výber. */
export function Tabs<V extends string>({
  items,
  value,
  onChange,
  variant = "line",
  floating,
  sticky,
  label,
}: {
  items: TabItem<V>[];
  value: V;
  onChange: (value: V) => void;
  variant?: "line" | "segmented";
  /** plávajúci nad obsahom (sklo); len pre variant segmented */
  floating?: boolean;
  /** záložky celej stránky: pri posune sa prilepia pod hlavičku ako plávajúce sklo */
  sticky?: boolean;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = items.findIndex((it) => it.value === value);
    const next = items[(i + (e.key === "ArrowRight" ? 1 : items.length - 1)) % items.length];
    onChange(next.value);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  }

  const list = (
    <div ref={ref} role="tablist" aria-label={label} className={cx(s.tabs, variant === "line" ? s.tabsLine : s.tabsSeg, floating && variant === "segmented" && s.tabsFloat)} onKeyDown={onKey}>
      {items.map((it) => (
        <button key={it.value} type="button" role="tab" aria-selected={it.value === value} tabIndex={it.value === value ? 0 : -1} className={s.tab} onClick={() => onChange(it.value)}>
          {it.label}
          {it.count !== undefined && <span className={cx(s.tabCount, s.num)}>{it.count}</span>}
        </button>
      ))}
    </div>
  );
  return sticky ? <StickyGlass>{list}</StickyGlass> : list;
}
