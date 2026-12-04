"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Icon } from "../../../ui";
import s from "./common.module.css";

export type MenuItem = { key: string; label: string; icon?: ReactNode; onSelect?: () => void; href?: string; danger?: boolean; disabled?: boolean };

/** Rozbaľovacia ponuka akcií („Viac“) — Esc a klik mimo ju zavrú. */
export function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const click = (e: MouseEvent) => ref.current && !e.composedPath().includes(ref.current) && setOpen(false);
    document.addEventListener("keydown", key);
    document.addEventListener("click", click);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("click", click);
    };
  }, [open]);
  return (
    <div className={s.menuWrap} ref={ref}>
      <Button variant="secondary" size="sm" iconOnly aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="more" />
      </Button>
      {open && (
        <div className={s.menu} role="menu">
          {items.map((it) => {
            const cls = `${s.menuItem} ${it.danger ? s.menuDanger : ""}`;
            const inner = (
              <>
                {it.icon}
                {it.label}
              </>
            );
            return it.href ? (
              <a key={it.key} role="menuitem" href={it.href} className={cls} onClick={() => setOpen(false)}>
                {inner}
              </a>
            ) : (
              <button
                key={it.key}
                type="button"
                role="menuitem"
                className={cls}
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onSelect?.();
                }}
              >
                {inner}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
