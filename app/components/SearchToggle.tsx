"use client";

import { useState } from "react";
import styles from "../dashboard/dashboard.module.css";

const SearchIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="2" />
    <path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);
const CloseIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

/* Hľadanie cez lupu: predvolene len okrúhle tlačidlo, po kliknutí sa rozbalí pole (s fokusom).
 * × alebo Esc zavrie a vyčistí; blur zavrie len pri prázdnom dopyte. Štýly (rosterSearch*) sú
 * v dashboard.module.css a počítajú s rodičom `ccToolbar` (mobil: otvorené pole = celý riadok).
 * Spoločné pre zoznam klientov a šablóny. */
export function SearchToggle({
  query,
  onQueryChange,
  placeholder,
  label,
  dataTour,
}: {
  query: string;
  onQueryChange: (q: string) => void;
  placeholder: string;
  /** aria-label tlačidla aj poľa */
  label: string;
  dataTour?: string;
}) {
  const [open, setOpen] = useState(false);
  const close = () => {
    onQueryChange("");
    setOpen(false);
  };
  return (
    <div className={`${styles.rosterSearch} ${open ? styles.rosterSearchOpen : ""}`} data-tour={dataTour}>
      {open && (
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          // Esc zavrie a vyčistí; blur zavrie len pri prázdnom dopyte (s dopytom ostane pole otvorené)
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
          }}
          onBlur={() => {
            if (!query.trim()) setOpen(false);
          }}
          placeholder={placeholder}
          className={styles.rosterSearchInput}
          aria-label={label}
        />
      )}
      <button
        type="button"
        className={styles.rosterSearchBtn}
        aria-label={label}
        aria-expanded={open}
        data-active={open || undefined}
        // mousedown nesmie vziať fokus poľu — inak by blur pole zavrel skôr než klik
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {open ? <CloseIcon /> : <SearchIcon />}
      </button>
    </div>
  );
}
