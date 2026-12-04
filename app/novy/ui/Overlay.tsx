"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "./Button";
import { cx } from "./cx";
import { Icon } from "./Icon";
import s from "./ui.module.css";

/**
 * Sheet (na mobile spodný panel, od 640 px dialóg v strede). Na natívnom <dialog>:
 * focus trap, Esc a návrat focusu rieši prehliadač. Klik na pozadie zatvorí.
 */
export function Sheet({ open, onClose, title, closeLabel, children }: { open: boolean; onClose: () => void; title: string; closeLabel: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={s.sheet}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <>
          <div className={s.sheetHead}>
            <h2 className={s.sheetTitle} id={titleId}>
              {title}
            </h2>
            <Button variant="ghost" size="sm" iconOnly aria-label={closeLabel} onClick={onClose}>
              <Icon name="x" />
            </Button>
          </div>
          <div className={s.sheetBody}>{children}</div>
        </>
      )}
    </dialog>
  );
}

/** Dialóg = rovnaký komponent ako Sheet (na desktope je v strede). */
export const Dialog = Sheet;

/* ---------- toast ---------- */

type ToastTone = "default" | "error";
type ToastItem = { id: number; text: string; tone: ToastTone };
const ToastCtx = createContext<((text: string, tone?: ToastTone) => void) | null>(null);

export function ToastProvider({ children, lift }: { children: ReactNode; /** nad spodnou lištou na mobile */ lift?: boolean }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const push = useCallback((text: string, tone: ToastTone = "default") => {
    const id = ++seq.current;
    setItems((cur) => [...cur.slice(-2), { id, text, tone }]);
    setTimeout(() => setItems((cur) => cur.filter((t) => t.id !== id)), 4000);
  }, []);

  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className={cx(s.toasts, lift && s.toastLift)} role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx(s.toast, t.tone === "error" && s.tone_error)}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const push = useContext(ToastCtx);
  if (!push) throw new Error("useToast mimo ToastProvider");
  return push;
}
