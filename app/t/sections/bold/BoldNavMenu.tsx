"use client";

// Mobilné menu lišty Bold (pod 680 px): tlačidlo s aria-expanded a zoznam kotiev. Zatvorí sa po kliknutí na odkaz
// aj klávesom Escape (fokus sa vráti na tlačidlo). Bez knižnice; pri väčšej šírke ho CSS skryje (odkazy sú v lište).

import { useNavMenu } from "../useNavMenu";
import styles from "./bold.module.css";

export function BoldNavMenu({ links, label, navLabel }: { links: { href: string; label: string }[]; label: string; navLabel: string }) {
  const { open, btn, id, toggle, close } = useNavMenu();
  if (links.length === 0) return null;
  return (
    <>
      <button ref={btn} type="button" className={styles.menuBtn} aria-expanded={open} aria-controls={id} aria-label={label} onClick={toggle} data-open={open ? "" : undefined}>
        <span className={styles.menuBars} aria-hidden="true" />
      </button>
      <nav id={id} aria-label={navLabel} className={styles.menuPanel} hidden={!open}>
        <ul>
          {links.map((l) => (
            <li key={l.href}>
              <a href={l.href} onClick={close}>
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
