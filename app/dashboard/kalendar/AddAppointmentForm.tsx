"use client";

import { useTranslations } from "next-intl";
import { useActionState, useRef, useEffect, useState, type FormEvent } from "react";
import {
  createAppointmentAction,
  updateAppointmentAction,
  type ActionState,
  type AppointmentFormValues,
} from "./actions";
import { ClientMultiSelect } from "../ClientMultiSelect";
import styles from "../dashboard.module.css";

const initialState: ActionState = { error: null };

const EMPTY: AppointmentFormValues = { client_id: "", client_ids: [], title: "", date: "", time: "", end_time: "", note: "" };

// Klient je voliteľný — bez neho ide o udalosť len pre trénera.
// Povinné polia — kontrolujú sa už v prehliadači, aby sa chýbajúce dali hneď zvýrazniť
// (serverová validácia v actions.ts ostáva ako poistka).
const REQUIRED = ["date", "time"] as const;
type RequiredField = (typeof REQUIRED)[number];

/**
 * Formulár termínu — nový (`appointmentId` chýba) aj úprava existujúceho. Nový termín
 * sa dá vytvoriť pre viacerých klientov naraz (ClientMultiSelect ako pri tréningovom pláne);
 * úprava existujúceho ostáva pre jedného klienta (každý má vlastný riadok). Klient je
 * voliteľný — bez neho ide o udalosť len pre trénera (client_id null, migrácia 0097).
 * Polia sú zámerne bez HTML5 `required`: bublina by bola v jazyku prehliadača a
 * ukázala by len prvé chýbajúce pole — namiesto toho onSubmit zvýrazní všetky naraz. Pri chybe akcia vráti zadané hodnoty
 * (`state.values`) — React 19 po akcii formulár resetuje na defaultValue, bez
 * toho sa po chybe validácie vymazal názov aj čas (QA 2026-09-23).
 */
export function AppointmentForm({
  clients,
  appointmentId,
  initial,
  onDone,
}: {
  clients: { id: string; full_name: string }[];
  appointmentId?: string;
  initial?: AppointmentFormValues;
  onDone?: () => void;
}) {
  const t = useTranslations("calendar.form");
  const editing = Boolean(appointmentId);
  const [state, formAction, pending] = useActionState(
    editing ? updateAppointmentAction : createAppointmentAction,
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const wasPending = useRef(false);
  const [missing, setMissing] = useState<Set<RequiredField>>(new Set());
  const defaultSelection = () => (clients.length === 1 ? [clients[0].id] : []);
  // výber klientov (len nový termín) — mimo `key` formulára, po chybe validácie ostáva
  const [selected, setSelected] = useState<string[]>(defaultSelection);

  // Stará serverová chyba sa skryje, keď človek upraví pole alebo spustí nové odoslanie;
  // nový výsledok akcie ju zobrazí znova.
  const [errorHidden, setErrorHidden] = useState(false);
  useEffect(() => {
    setErrorHidden(false);
  }, [state]);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    setErrorHidden(true);
    const data = new FormData(e.currentTarget);
    const empty = new Set(REQUIRED.filter((k) => !String(data.get(k) ?? "").trim()));
    setMissing(empty);
    if (empty.size > 0) e.preventDefault();
  };
  // Po vyplnení pole prestane svietiť hneď, nie až pri ďalšom odoslaní.
  const clear = (field: RequiredField) => () =>
    setMissing((m) => {
      if (!m.has(field)) return m;
      const next = new Set(m);
      next.delete(field);
      return next;
    });
  const invalid = (field: RequiredField) => (missing.has(field) ? styles.fieldMissing : "");

  useEffect(() => {
    if (wasPending.current && !pending && !state.error) {
      // Úspech: nový termín → prázdny formulár (a `onDone`, ak ho volajúci chce zavrieť —
      // okno dňa v mesačnom kalendári); úprava → zavrieť editor.
      if (editing) onDone?.();
      else {
        formRef.current?.reset();
        setSelected(defaultSelection());
        onDone?.();
      }
    }
    wasPending.current = pending;
    // defaultSelection závisí len od `clients`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, state.error, editing, onDone]);

  const v = state.values ?? initial ?? EMPTY;

  return (
    // key: po chybe sa formulár pre-renderuje s práve zadanými hodnotami ako defaultValue
    <form
      key={JSON.stringify(state.values ?? null)}
      ref={formRef}
      action={formAction}
      onSubmit={onSubmit}
      onChange={() => setErrorHidden(true)}
      noValidate
      className={styles.addClientForm}
    >
      {appointmentId && <input type="hidden" name="appointment_id" value={appointmentId} />}
      {!editing && clients.length > 0 && (
        <ClientMultiSelect
          clients={clients}
          selected={selected}
          onChange={(ids) => {
            setSelected(ids);
          }}
          disabled={pending}
        />
      )}
      {!editing && selected.length === 0 && (
        <p className={styles.formHint} data-testid="own-event-hint">
          {t("ownHint")}
        </p>
      )}
      <div className={styles.addClientFields}>
        {editing && (
          <select
            name="client_id"
            disabled={pending}
            className={styles.addClientInput}
            defaultValue={v.client_id}
            aria-label={t("client")}
          >
            <option value="">{t("noClient")}</option>
            {/* klient termínu, ktorý nie je v ponuke — bez tejto voľby by výber potichu spadol na „Bez klienta“ */}
            {v.client_id && !clients.some((c) => c.id === v.client_id) && <option value={v.client_id}>{t("client")}</option>}
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.full_name}
              </option>
            ))}
          </select>
        )}
        <input
          name="title"
          type="text"
          placeholder={t("titlePlaceholder")}
          maxLength={200}
          defaultValue={v.title}
          disabled={pending}
          className={styles.addClientInput}
        />
      </div>
      <div className={styles.addClientFieldsRow}>
        <label className={styles.timeField}>
          <span className={styles.timeFieldLabel}>{t("date")}</span>
          <input
            name="date"
            type="date"
            defaultValue={v.date}
            disabled={pending}
            className={`${styles.addClientInputSm} ${invalid("date")}`}
            onChange={clear("date")}
            aria-invalid={missing.has("date") || undefined}
          />
        </label>
        <label className={styles.timeField}>
          <span className={styles.timeFieldLabel}>{t("from")}</span>
          <input
            name="time"
            type="time"
            defaultValue={v.time}
            disabled={pending}
            className={`${styles.addClientInputSm} ${invalid("time")}`}
            onChange={clear("time")}
            aria-invalid={missing.has("time") || undefined}
          />
        </label>
        <label className={styles.timeField}>
          <span className={styles.timeFieldLabel}>{t("to")}</span>
          <input name="end_time" type="time" defaultValue={v.end_time} disabled={pending} className={styles.addClientInputSm} />
        </label>
      </div>
      <div className={styles.addClientFields}>
        <input
          name="note"
          type="text"
          placeholder={t("notePlaceholder")}
          maxLength={1000}
          defaultValue={v.note}
          disabled={pending}
          className={styles.addClientInput}
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>
          {pending
            ? t("saving")
            : editing
              ? t("saveChanges")
              : selected.length > 1
                ? t("addFor", { count: selected.length })
                : selected.length === 0
                  ? t("addOwn")
                  : t("add")}
        </button>
        {editing && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onDone} disabled={pending}>
            {t("cancel")}
          </button>
        )}
      </div>
      {!editing && selected.length > 1 && (
        <p className={styles.formHint}>{t("multiHint")}</p>
      )}
      {missing.size > 0 ? (
        <p className={styles.noWorkouts} role="alert">
          {t("fillRequired")}
        </p>
      ) : (
        state.error && !pending && !errorHidden && <p className={styles.noWorkouts}>{state.error}</p>
      )}
    </form>
  );
}
