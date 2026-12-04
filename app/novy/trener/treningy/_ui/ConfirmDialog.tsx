"use client";

import { Button, Dialog } from "../../../ui";
import { useTr } from "../_i18n";
import s from "./common.module.css";

/** Potvrdenie nevratnej akcie (Sheet/Dialog z ui). */
export function ConfirmDialog({
  open,
  title,
  text,
  confirmLabel,
  busy,
  error,
  danger = true,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  text: string;
  confirmLabel: string;
  busy?: boolean;
  error?: string | null;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useTr();
  return (
    <Dialog open={open} onClose={onClose} title={title} closeLabel={t("tr.close")}>
      <p className={s.confirmText}>{text}</p>
      {error && (
        <p className={s.errorLine} role="alert">
          {error}
        </p>
      )}
      <div className={s.confirmActions}>
        <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
          {t("tr.cancel")}
        </Button>
        <Button size="sm" className={danger ? s.dangerBtn : undefined} onClick={onConfirm} busy={busy}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
