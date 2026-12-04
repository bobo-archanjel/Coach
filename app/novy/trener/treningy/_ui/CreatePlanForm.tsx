"use client";

import { useActionState, useState } from "react";
import { Button, ErrorText, TextField, useToast } from "../../../ui";
import { createPlan } from "../actions";
import { useTr, useTrN } from "../_i18n";
import { ClientPicker } from "./ClientPicker";
import type { ClientOption } from "./types";
import s from "./forms.module.css";

/** Nový plán pre jedného alebo viacerých klientov (jeden koncept, ostatní sú príjemcovia). */
export function CreatePlanForm({ clients, preview, onCancel }: { clients: ClientOption[]; preview: boolean; onCancel: () => void }) {
  const t = useTr();
  const tn = useTrN();
  const toast = useToast();
  const [state, action, pending] = useActionState(createPlan, { error: null });
  const [selected, setSelected] = useState<string[]>(() => (clients.length === 1 ? [clients[0].id] : []));
  const [missing, setMissing] = useState(false);

  if (clients.length === 0) return <p className={s.hint}>{t("tr.create.noClients")}</p>;

  return (
    <form
      action={action}
      className={s.form}
      aria-label={t("tr.create.formLabel")}
      onSubmit={(e) => {
        if (preview) {
          e.preventDefault();
          toast(t("tr.previewNote"));
        } else if (selected.length === 0) {
          e.preventDefault();
          setMissing(true);
        }
      }}
    >
      <ClientPicker clients={clients} selected={selected} onChange={(ids) => (setSelected(ids), ids.length > 0 && setMissing(false))} invalid={missing} disabled={pending} />
      <TextField label={t("tr.create.name")} name="name" placeholder={t("tr.create.namePlaceholder")} required disabled={pending} maxLength={120} />
      {selected.length > 1 && <p className={s.hint}>{t("tr.create.multiHint")}</p>}
      {missing && <ErrorText>{t("tr.create.chooseClient")}</ErrorText>}
      {state.error && <ErrorText>{state.error}</ErrorText>}
      <div className={s.actions}>
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={pending}>
          {t("tr.cancel")}
        </Button>
        <Button size="sm" type="submit" busy={pending}>
          {selected.length > 1 ? tn("tr.create.createFor", selected.length) : t("tr.create.create")}
        </Button>
      </div>
    </form>
  );
}
