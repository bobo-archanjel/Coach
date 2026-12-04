"use client";

import { useRef, useState, useTransition } from "react";
import { Button, Ticks } from "../../../ui";
import { updateExerciseEntryAction } from "@/app/dashboard/treningy/actions";
import { EXERCISE_NOTE_MAX } from "@/lib/workouts/exerciseNote";
import { TIMED_MAX_S, timedReps, timedSeconds } from "@/lib/workouts/timedReps";
import type { SupersetPos } from "@/lib/workouts/superset";
import { muscleGroupLabel } from "@/lib/i18n/muscles";
import { useTr, useTrLocale } from "../_i18n";
import { XIcon } from "./icons";
import { Thumb } from "./Thumb";
import type { LibItem, WorkoutExerciseEntry } from "./types";
import s from "./builder.module.css";
import c from "./common.module.css";

export type RowCtx = {
  planId: string;
  preview: boolean;
  onDone: () => void;
  notify: (text: string, error?: boolean) => void;
};

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`${c.fld} ${className ?? ""}`}>
      <span className={c.fldLabel}>{label}</span>
      {children}
    </label>
  );
}

function EditForm({
  entry,
  dayId,
  ctx,
  onClose,
}: {
  entry: WorkoutExerciseEntry;
  dayId: string;
  ctx: RowCtx;
  onClose: () => void;
}) {
  const t = useTr();
  const initialSeconds = timedSeconds(entry.reps);
  const [mode, setMode] = useState<"reps" | "time">(
    initialSeconds != null ? "time" : "reps",
  );
  const [reps, setReps] = useState(
    initialSeconds != null ? "" : (entry.reps ?? ""),
  );
  const [seconds, setSeconds] = useState(
    initialSeconds != null ? String(initialSeconds) : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ctx.preview) return ctx.notify(t("tr.previewNote"));
    const fd = new FormData(e.currentTarget);
    const n = Number(seconds);
    fd.set(
      "reps",
      mode === "time"
        ? Number.isInteger(n) && n > 0
          ? timedReps(n)
          : ""
        : reps.trim(),
    );
    fd.set("day_id", dayId);
    fd.set("plan_id", ctx.planId);
    fd.set("entry_id", entry.entry_id);
    setError(null);
    start(async () => {
      const res = await updateExerciseEntryAction({ error: null }, fd);
      if (res.error) return setError(res.error);
      ctx.onDone();
      onClose();
    });
  }

  return (
    <li className={s.editItem}>
      <form ref={ref} className={s.edit} onSubmit={submit}>
        <div className={s.editTop}>
          <span className={s.editName}>{entry.exercise_name}</span>
        </div>
        <div className={s.editGrid}>
          <Field label={t("tr.b.sets")}>
            <input
              className={c.inp}
              name="sets"
              type="number"
              min={1}
              defaultValue={entry.sets}
              required
              autoFocus
            />
          </Field>
          <div className={c.fld}>
            <div className={s.modeRow}>
              <span className={c.fldLabel}>
                {mode === "reps" ? t("tr.b.reps") : t("tr.lbl.time")}
              </span>
              <span
                className={s.mode}
                role="radiogroup"
                aria-label={t("tr.lbl.repsAria")}
              >
                {(["reps", "time"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    onClick={() => setMode(m)}
                  >
                    {m === "reps" ? t("tr.lbl.reps") : t("tr.lbl.time")}
                  </button>
                ))}
              </span>
            </div>
            {mode === "reps" ? (
              <input
                className={c.inp}
                type="text"
                maxLength={20}
                value={reps}
                onChange={(e) => setReps(e.target.value)}
                placeholder="10 / 8-12"
                aria-label={t("tr.b.reps")}
                required
              />
            ) : (
              <input
                className={c.inp}
                type="number"
                min={1}
                max={TIMED_MAX_S}
                value={seconds}
                onChange={(e) => setSeconds(e.target.value)}
                placeholder="60 s"
                aria-label={t("tr.lbl.timeAria")}
                required
              />
            )}
          </div>
          <Field label={t("tr.b.load")}>
            <input
              className={c.inp}
              name="load_kg"
              type="number"
              step="0.5"
              defaultValue={entry.load_kg ?? ""}
              placeholder="—"
            />
          </Field>
          <Field label={t("tr.b.rest")}>
            <input
              className={c.inp}
              name="rest_seconds"
              type="number"
              defaultValue={entry.rest_seconds ?? ""}
              placeholder="—"
            />
          </Field>
          <Field label={t("tr.b.note")} className={s.noteField}>
            {/* pole „tempo“ v dátach = poznámka k cviku (lib/workouts/exerciseNote.ts) */}
            <textarea
              className={c.inp}
              name="tempo"
              rows={2}
              maxLength={EXERCISE_NOTE_MAX}
              defaultValue={entry.tempo ?? ""}
              placeholder={t("tr.b.notePlaceholder")}
            />
          </Field>
        </div>
        {error && (
          <p className={c.errorLine} role="alert">
            {error}
          </p>
        )}
        <div className={s.editActions}>
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            disabled={pending}
          >
            {t("tr.cancel")}
          </Button>
          <Button size="sm" type="submit" busy={pending}>
            {t("tr.b.save")}
          </Button>
        </div>
      </form>
    </li>
  );
}

export function ExerciseRow({
  entry,
  dayId,
  ctx,
  lib,
  superset,
  isFirst,
  isLast,
  busy,
  editing,
  onEdit,
  onMove,
  onRemove,
  onDetail,
}: {
  entry: WorkoutExerciseEntry;
  dayId: string;
  ctx: RowCtx;
  lib: LibItem | undefined;
  superset: SupersetPos | null;
  isFirst: boolean;
  isLast: boolean;
  busy: boolean;
  editing: boolean;
  onEdit: (on: boolean) => void;
  onMove: (dir: "up" | "down") => void;
  onRemove: () => void;
  onDetail: () => void;
}) {
  const t = useTr();
  const locale = useTrLocale();
  if (editing)
    return (
      <EditForm
        entry={entry}
        dayId={dayId}
        ctx={ctx}
        onClose={() => onEdit(false)}
      />
    );

  const tag = superset ? `${superset.letter}${superset.index}` : null;
  const muscle = lib?.muscle
    ? muscleGroupLabel(lib.muscle, locale.startsWith("cs") ? "cs" : "sk")
    : null;
  const rest =
    superset && !superset.last
      ? t("tr.b.ssNext", { next: `${superset.letter}${superset.index + 1}` })
      : superset
        ? entry.rest_seconds
          ? t("tr.b.ssRoundRest", { seconds: entry.rest_seconds })
          : t("tr.b.ssRoundNoRest")
        : entry.rest_seconds
          ? t("tr.b.restValue", { seconds: entry.rest_seconds })
          : null;

  return (
    <li
      className={`${s.row} ${superset ? s.ss : ""}`}
      data-superset={tag ?? undefined}
    >
      <button
        type="button"
        className={s.thumbBtn}
        onClick={onDetail}
        disabled={!entry.exercise_id}
        aria-label={t("tr.b.exerciseDetail", { name: entry.exercise_name })}
      >
        <Thumb src={lib?.img ?? null} size={44} />
      </button>
      <div className={s.info}>
        <div className={s.nameLine}>
          {tag && <span className={s.ssTag}>{tag}</span>}
          <span className={s.name}>{entry.exercise_name}</span>
        </div>
        <div className={s.sub}>
          {muscle && <span>{muscle}</span>}
          {entry.tempo && <span className={s.noteText}>„{entry.tempo}“</span>}
        </div>
      </div>
      <div className={s.spec}>
        <Ticks
          total={Math.min(entry.sets, 10)}
          done={Math.min(entry.sets, 10)}
          size="sm"
          label={`${entry.sets}`}
        />
        <span className={s.specMain}>
          {entry.sets} × {entry.reps}
        </span>
        {entry.load_kg ? (
          <span className={s.specSoft}>{entry.load_kg} kg</span>
        ) : null}
        {rest && <span className={s.specSoft}>{rest}</span>}
      </div>
      <div className={s.actions}>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t("tr.b.moveUp")}
          disabled={isFirst || busy}
          onClick={() => onMove("up")}
        >
          <XIcon name="up" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t("tr.b.moveDown")}
          disabled={isLast || busy}
          onClick={() => onMove("down")}
        >
          <XIcon name="down" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t("tr.b.editExercise")}
          onClick={() => onEdit(true)}
        >
          <XIcon name="pencil" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t("tr.b.removeExercise")}
          onClick={onRemove}
        >
          <XIcon name="trash" />
        </Button>
      </div>
    </li>
  );
}
