"use client";

import { useMemo, useState } from "react";
import { Avatar, Checkbox } from "../../../ui";
import { useTr } from "../_i18n";
import s from "./forms.module.css";

const norm = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Výber jedného alebo viacerých klientov (hľadanie, „Vybrať všetkých“). Do formulára posiela skryté `client_id`. */
export function ClientPicker({ clients, selected, onChange, invalid, disabled }: { clients: { id: string; full_name: string }[]; selected: string[]; onChange: (ids: string[]) => void; invalid?: boolean; disabled?: boolean }) {
  const t = useTr();
  const [q, setQ] = useState("");
  const set = useMemo(() => new Set(selected), [selected]);
  const shown = useMemo(() => {
    const n = norm(q.trim());
    return n ? clients.filter((c) => norm(c.full_name).includes(n)) : clients;
  }, [clients, q]);
  const emit = (next: Set<string>) => onChange(clients.filter((c) => next.has(c.id)).map((c) => c.id));
  const allShown = shown.length > 0 && shown.every((c) => set.has(c.id));

  return (
    <fieldset className={`${s.picker} ${invalid ? s.pickerInvalid : ""}`} disabled={disabled}>
      <legend className={s.legend}>{t("tr.pick.title")}</legend>
      {selected.map((id) => (
        <input key={id} type="hidden" name="client_id" value={id} />
      ))}
      {clients.length > 6 && <input className={s.pickerSearch} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("tr.pick.search")} aria-label={t("tr.pick.search")} />}
      {clients.length > 1 && (
        <div className={s.pickerBar}>
          <span>{selected.length === 0 ? t("tr.pick.none") : t("tr.pick.selected", { count: selected.length })}</span>
          <button
            type="button"
            onClick={() => {
              const next = new Set(set);
              for (const c of shown) {
                if (allShown) next.delete(c.id);
                else next.add(c.id);
              }
              emit(next);
            }}
          >
            {allShown ? t("tr.pick.clear") : t("tr.pick.all")}
          </button>
        </div>
      )}
      <div className={s.pickerList}>
        {shown.map((c) => (
          <div key={c.id} className={s.pickerRow}>
            <Avatar name={c.full_name} size={28} />
            <Checkbox
              checked={set.has(c.id)}
              onChange={() => {
                const next = new Set(set);
                if (next.has(c.id)) next.delete(c.id);
                else next.add(c.id);
                emit(next);
              }}
            >
              {c.full_name}
            </Checkbox>
          </div>
        ))}
        {shown.length === 0 && <p className={s.pickerEmpty}>{t("tr.pick.noMatch")}</p>}
      </div>
    </fieldset>
  );
}
