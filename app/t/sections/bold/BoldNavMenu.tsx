"use client";

// Mobilné menu lišty Bold (pod 760 px): tlačidlo s aria-expanded a zoznam kotiev. Zatvorí sa po kliknutí na odkaz
// aj klávesom Escape (fokus sa vráti na tlačidlo). Bez knižnice; pri väčšej šírke ho CSS skryje (odkazy sú v lište).

import { useEffect, useId, useRef, useState } from "react";
import styles from "./bold.module.css";

export function BoldNavMenu({ links, label, navLabel }: { links: { href: string; label: string }[]; label: string; navLabel: string }) {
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
  if (links.length === 0) return null;
  return (
    <>
      <button ref={btn} type="button" className={styles.menuBtn} aria-expanded={open} aria-controls={id} aria-label={label} onClick={() => setOpen((o) => !o)} data-open={open ? "" : undefined}>
        <span className={styles.menuBars} aria-hidden="true" />
      </button>
      <nav id={id} aria-label={navLabel} className={styles.menuPanel} hidden={!open}>
        <ul>
          {links.map((l) => (
            <li key={l.href}>
              <a href={l.href} onClick={() => setOpen(false)}>
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
