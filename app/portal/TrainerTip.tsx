"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import styles from "./portal.module.css";

/**
 * „Tip od trénera“ — poznámka k cviku z plánu (v dátach `tempo`) počas tréningu.
 * Viacriadková; dlhšiu zbalí na 3 riadky s prepínačom „Viac“.
 */
export function TrainerTip({ text }: { text: string }) {
  const t = useTranslations("workout");
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      if (!open) setOverflowing(el.scrollHeight - el.clientHeight > 1);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [text, open]);

  return (
    <div className={styles.tipCard} data-testid="trainer-tip">
      <svg className={styles.tipIcon} width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M3 3.5h10a1 1 0 0 1 1 1v5.5a1 1 0 0 1-1 1H8l-3 2.5V11H3a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
      <div className={styles.tipBody}>
        <span className={styles.tipTitle}>{t("tipTitle")}</span>
        <p ref={ref} className={`${styles.tipText} ${open ? "" : styles.tipClamp}`}>
          {text}
        </p>
        {(overflowing || open) && (
          <button type="button" className={styles.tipToggle} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? t("tipLess") : t("tipMore")}
          </button>
        )}
      </div>
    </div>
  );
}
