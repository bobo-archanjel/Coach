"use client";

import { useState } from "react";
import type { ExerciseHistory } from "@/lib/gamification/progression";
import { progressionHint } from "@/lib/gamification/progression";
import { exerciseKeyOf } from "@/lib/gamification/records";
import { parseReps, parseWeight } from "@/lib/workouts/setInput";
import type { PortalExercise } from "@/lib/portal/types";
import {
  ADDED_NAME_MAX,
  displayOrder,
  formExercises,
  isTimedExercise,
  type WorkoutFormValues,
} from "@/app/portal/WorkoutSetsFields";
import { Button, Icon, Ticks } from "../../ui";
import { useIntlLocale, useK } from "../i18n";
import s from "./workout.module.css";
import k from "../_ui/kui.module.css";


const ADDED_SETS = 3;

function dropIndex<T>(rec: Record<number, T>, at: number): Record<number, T> {
  const out: Record<number, T> = {};
  for (const [key, v] of Object.entries(rec)) {
    const i = Number(key);
    if (i < at) out[i] = v;
    else if (i > at) out[i - 1] = v;
  }
  return out;
}

/**
 * Cviky a série formulára zápisu tréningu (nový zápis aj „Upraviť hodnoty“). Stav drží rodič
 * (WorkoutFormValues z app/portal/WorkoutSetsFields — rovnaký tvar, koncept aj odoslanie).
 * `checkable` = odškrtávanie sérií (len počas tréningu, riadi postup značiek).
 */
export function ExerciseSets({
  exercises: planExercises,
  values,
  onChange,
  showInvalid,
  checkable,
  hints,
}: {
  exercises: PortalExercise[];
  values: WorkoutFormValues;
  onChange: (next: WorkoutFormValues) => void;
  showInvalid: boolean;
  checkable?: boolean;
  hints?: Record<string, ExerciseHistory>;
}) {
  const t = useK();
  const locale = useIntlLocale();
  const fmt = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 2 });
  const all = formExercises(planExercises, values);
  const order = displayOrder(all.length, values);
  const checked = values.checked ?? {};
  const added = values.added ?? [];
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState("");

  const setRows = (i: number, rows: { reps: string; weight: string }[]) => onChange({ ...values, rows: { ...values.rows, [i]: rows } });

  function hintFor(ex: PortalExercise): string | null {
    const hist = hints?.[exerciseKeyOf(ex.name)];
    if (!hist) return null;
    const h = progressionHint(hist.lastSets, { plannedReps: ex.plannedReps, timed: isTimedExercise(ex) });
    if (!h) return null;
    switch (h.kind) {
      case "weight":
        return t("log.hintWeight", { lastWeight: fmt(h.lastWeight), lastReps: h.lastReps, nextWeight: fmt(h.nextWeight) });
      case "reps":
        return t("log.hintReps", { lastWeight: fmt(h.lastWeight), lastReps: h.lastReps, nextReps: h.nextReps });
      case "bodyweight":
        return t("log.hintBodyweight", { lastReps: h.lastReps, nextReps: h.nextReps });
      case "time":
        return t("log.hintTime", { last: h.lastSeconds, next: h.nextSeconds });
    }
  }

  function toggleCheck(i: number, setIdx: number) {
    const n = (values.rows[i] ?? []).length;
    const cur = Array.from({ length: n }, (_, k2) => checked[i]?.[k2] === true);
    cur[setIdx] = !cur[setIdx];
    onChange({ ...values, checked: { ...checked, [i]: cur } });
  }

  function addSet(i: number) {
    const rows = values.rows[i] ?? [];
    const last = rows[rows.length - 1];
    setRows(i, [...rows, { reps: last?.reps ?? "", weight: last?.weight ?? "" }]);
  }

  function removeSet(i: number) {
    const rows = values.rows[i] ?? [];
    if (rows.length <= 1) return;
    onChange({
      ...values,
      rows: { ...values.rows, [i]: rows.slice(0, -1) },
      checked: { ...checked, [i]: (checked[i] ?? []).slice(0, rows.length - 1) },
    });
  }

  function addExercise() {
    const name = newName.trim().slice(0, ADDED_NAME_MAX);
    if (!name) return;
    const at = all.length;
    onChange({
      ...values,
      added: [...added, { name }],
      rows: { ...values.rows, [at]: Array.from({ length: ADDED_SETS }, () => ({ reps: "", weight: "" })) },
      order: [...order, at],
      ...(values.supersets && { supersets: [...values.supersets, null] }),
    });
    setNewName("");
    setAddOpen(false);
  }

  function removeExercise(i: number) {
    const addedIdx = i - planExercises.length;
    if (addedIdx < 0) return;
    onChange({
      ...values,
      added: added.filter((_, a) => a !== addedIdx),
      rows: dropIndex(values.rows, i),
      notes: dropIndex(values.notes, i),
      checked: dropIndex(checked, i),
      order: order.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)),
      supersets: values.supersets?.filter((_, a) => a !== i),
    });
  }

  return (
    <div>
      {order.map((i) => {
        const ex = all[i];
        const rows = values.rows[i] ?? [];
        const timed = isTimedExercise(ex);
        const doneSets = rows.filter((_, si) => checked[i]?.[si] === true).length;
        const hint = checkable ? hintFor(ex) : null;
        const meta = [ex.scheme, ex.load, ex.rest ? t("log.rest", { rest: ex.rest }) : ""].filter(Boolean).join(" · ");
        const note = values.notes[i];
        return (
          <section key={i} className={s.ex} data-ex-idx={i}>
            <div className={s.exHead}>
              <div>
                <h3 className={s.exName}>{ex.name}</h3>
                {meta && <p className={s.exMeta}>{meta}</p>}
              </div>
              {checkable && rows.length > 0 && <Ticks size="sm" total={rows.length} done={doneSets} label={t("log.setsDone", { done: doneSets, total: rows.length })} />}
            </div>
            {hint && <p className={s.hint}>{hint}</p>}
            <div className={s.sets}>
              <span />
              <span className={s.colHead}>{timed ? t("log.seconds") : t("log.reps")}</span>
              <span className={s.colHead}>{t("log.kg")}</span>
              <span />
              {rows.map((row, si) => {
                const repsBad = showInvalid && parseReps(row.reps).error != null;
                const weightBad = showInvalid && parseWeight(row.weight).error != null;
                return (
                  <SetRow
                    key={si}
                    no={si + 1}
                    row={row}
                    repsBad={repsBad}
                    weightBad={weightBad}
                    placeholderReps={ex.plannedReps && !/^\d+$/.test(ex.plannedReps.trim()) ? ex.plannedReps : ""}
                    placeholderKg={ex.loadKg != null ? fmt(ex.loadKg) : ""}
                    checkable={checkable}
                    checked={checked[i]?.[si] === true}
                    onRow={(r) => setRows(i, rows.map((x, xi) => (xi === si ? r : x)))}
                    onCheck={() => toggleCheck(i, si)}
                    checkAria={t("log.checkAria", { n: si + 1 })}
                    repsAria={t("log.repsAria", { n: si + 1 })}
                    kgAria={t("log.kgAria", { n: si + 1 })}
                  />
                );
              })}
            </div>
            <div className={s.exTools}>
              <Button variant="ghost" size="sm" onClick={() => addSet(i)}>
                <Icon name="plus" size={16} />
                {t("log.addSet")}
              </Button>
              {rows.length > 1 && (
                <Button variant="ghost" size="sm" onClick={() => removeSet(i)}>
                  {t("log.removeSet")}
                </Button>
              )}
              {note === undefined && (
                <Button variant="ghost" size="sm" onClick={() => onChange({ ...values, notes: { ...values.notes, [i]: "" } })}>
                  {t("log.addNote")}
                </Button>
              )}
              {i >= planExercises.length && (
                <Button variant="ghost" size="sm" onClick={() => removeExercise(i)}>
                  {t("log.removeExercise")}
                </Button>
              )}
            </div>
            {note !== undefined && (
              <input
                className={`${k.field} ${s.note}`}
                value={note}
                maxLength={300}
                placeholder={t("log.notePlaceholder")}
                aria-label={t("log.noteAria", { exercise: ex.name })}
                onChange={(e) => onChange({ ...values, notes: { ...values.notes, [i]: e.target.value } })}
              />
            )}
          </section>
        );
      })}
      {addOpen ? (
        <div className={s.addEx}>
          <input
            className={k.field}
            autoFocus
            value={newName}
            maxLength={ADDED_NAME_MAX}
            placeholder={t("log.newExercisePlaceholder")}
            aria-label={t("log.newExerciseAria")}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addExercise();
              }
            }}
          />
          <Button size="sm" onClick={addExercise} disabled={!newName.trim()}>
            {t("log.add")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAddOpen(false)}>
            {t("common.cancel")}
          </Button>
        </div>
      ) : (
        <div className={s.addEx}>
          <Button variant="ghost" size="sm" onClick={() => setAddOpen(true)}>
            <Icon name="plus" size={16} />
            {t("log.addExercise")}
          </Button>
        </div>
      )}
    </div>
  );
}

function SetRow({
  no,
  row,
  repsBad,
  weightBad,
  placeholderReps,
  placeholderKg,
  checkable,
  checked,
  onRow,
  onCheck,
  repsAria,
  kgAria,
  checkAria,
}: {
  no: number;
  row: { reps: string; weight: string };
  repsBad: boolean;
  weightBad: boolean;
  placeholderReps: string;
  placeholderKg: string;
  checkable?: boolean;
  checked: boolean;
  onRow: (r: { reps: string; weight: string }) => void;
  onCheck: () => void;
  repsAria: string;
  kgAria: string;
  checkAria: string;
}) {
  return (
    <>
      <span className={s.setNo}>{no}</span>
      <input
        className={`${k.field} ${repsBad ? k.fieldBad : ""}`}
        inputMode="numeric"
        autoComplete="off"
        value={row.reps}
        placeholder={placeholderReps}
        aria-label={repsAria}
        aria-invalid={repsBad || undefined}
        onChange={(e) => onRow({ ...row, reps: e.target.value })}
      />
      <input
        className={`${k.field} ${weightBad ? k.fieldBad : ""}`}
        inputMode="decimal"
        autoComplete="off"
        value={row.weight}
        placeholder={placeholderKg}
        aria-label={kgAria}
        aria-invalid={weightBad || undefined}
        onChange={(e) => onRow({ ...row, weight: e.target.value })}
      />
      {checkable ? (
        <button type="button" className={`${s.check} ${checked ? s.checkOn : ""}`} aria-pressed={checked} aria-label={checkAria} onClick={onCheck}>
          <Icon name="check" size={18} strokeWidth={2.25} />
        </button>
      ) : (
        <span />
      )}
    </>
  );
}
