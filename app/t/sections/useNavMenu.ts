"use client";

// Spoločná logika mobilného menu lišty (Bold, Fresh): stav otvorenia, Escape zatvorí a vráti fokus na tlačidlo,
// close() sa volá po kliknutí na odkaz.

import { useCallback, useEffect, useId, useRef, useState } from "react";

export function useNavMenu() {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  const toggle = useCallback(() => setOpen((o) => !o), []);
  const close = useCallback(() => setOpen(false), []);
  return { open, btn, id, toggle, close };
}
