"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ExerciseHistory } from "@/lib/gamification/progression";
import type { LoggedExercise, PortalExercise, TodayOtherWorkout, TodaySession } from "@/lib/portal/types";
import { isStillEditable, workoutStats } from "@/lib/workouts/completed";
import { finishWorkoutAction, updateWorkoutLogAction } from "@/app/portal/actions";
import {
  WORKOUT_STARTED_EVENT,
  clearWorkoutDraft,
  clearWorkoutStarted,
  getWorkoutStartedAt,
  isWorkoutStarted,
  loadWorkoutDraft,
  markWorkoutStarted,
  saveWorkoutDraft,
} from "@/app/portal/workoutSession";
import {
  buildEntriesPayload,
  formExercises,
  formValuesFromLog,
  plannedFormValues,
  type WorkoutFormValues,
} from "@/app/portal/WorkoutSetsFields";
import { Button, Card, ChoiceTile, Icon, Sheet, Textarea, Ticks, useToast } from "../../ui";
import { useIntlLocale, useK } from "../i18n";
import { FloatingBar } from "../_ui/FloatingBar";
import { ExerciseSets } from "./ExerciseSets";
import s from "./workout.module.css";

function subscribeStarted(onChange: () => void): () => void {
  window.addEventListener(WORKOUT_STARTED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(WORKOUT_STARTED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

const planMeta = (ex: PortalExercise) => [ex.scheme, ex.load].filter(Boolean).join(" · ");

/** Hlavná karta Dnes: ďalší tréning → zápis → hotový tréning. */
export function TodayWorkout({
  session,
  planName,
  planSwitch,
  hints,
  preview,
}: {
  session: TodaySession;
  planName: string | null;
  planSwitch?: React.ReactNode;
  hints?: Record<string, ExerciseHistory>;
  preview: boolean;
}) {
  const t = useK();
  if (session.kind === "complete") {
    return (
      <Card pad={20}>
        <p className={s.kicker}>{planName ? t("today.planNamed", { name: planName }) : t("today.plan")}</p>
        <h2 className={s.title}>{t("today.planFinished")}</h2>
        <p className={s.hintLine}>{t("today.allDaysDone", { count: session.completedCount })}</p>
        {planSwitch && <div className={s.cta}>{planSwitch}</div>}
      </Card>
    );
  }
  if (session.kind === "done") {
    return (
      <DoneCard
        title={session.title}
        kicker={t("today.doneToday")}
        logId={session.logId ?? null}
        editableUntil={session.editableUntil ?? null}
        completedAt={session.completedAt ?? null}
        rpe={session.sessionRpe ?? null}
        note={session.sessionNote ?? null}
        logged={session.loggedExercises}
        compare={session.compare ?? null}
        exercises={session.exercises}
        preview={preview}
      />
    );
  }
  return <TrainingCard session={session} planName={planName} planSwitch={planSwitch} hints={hints} preview={preview} />;
}

function TrainingCard({
  session,
  planName,
  planSwitch,
  hints,
  preview,
}: {
  session: TodaySession;
  planName: string | null;
  planSwitch?: React.ReactNode;
  hints?: Record<string, ExerciseHistory>;
  preview: boolean;
}) {
  const t = useK();
  const router = useRouter();
  const toast = useToast();
  const dayId = session.dayId;
  const exercises = session.exercises;
  const storedStarted = useSyncExternalStore(
    subscribeStarted,
    () => (dayId && isWorkoutStarted(dayId) ? "yes" : "no"),
    () => "unknown",
  );
  const [localStarted, setLocalStarted] = useState(false);
  const started = Boolean(dayId) && (localStarted || storedStarted === "yes");
  const signature = exercises.map((ex) => ex.entryId ?? ex.name).join("|");
  const [values, setValues] = useState<WorkoutFormValues>(() => {
    const draft = dayId ? loadWorkoutDraft(dayId, signature) : null;
    return draft
      ? { rows: draft.rows, notes: draft.notes, rpe: draft.rpe, sessionNote: draft.sessionNote, added: draft.added, supersets: draft.supersets, order: draft.order, checked: draft.checked, collapsed: draft.collapsed }
      : plannedFormValues(exercises);
  });
  const [sheet, setSheet] = useState(false);
  const [showInvalid, setShowInvalid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (started && dayId) saveWorkoutDraft(dayId, { signature, ...values });
  }, [started, dayId, signature, values]);

  const all = formExercises(exercises, values);
  const totalSets = all.reduce((n, _, i) => n + (values.rows[i]?.length ?? 0), 0);
  const doneSets = all.reduce((n, _, i) => n + (values.rows[i] ?? []).filter((_r, si) => values.checked?.[i]?.[si] === true).length, 0);
  const { summary, entries } = useMemo(() => buildEntriesPayload(exercises, values), [exercises, values]);
  const emptyNames = summary.emptyExercises.map((i) => all[i]?.name).filter(Boolean);

  const begin = () => {
    if (!dayId) return;
    setLocalStarted(true);
    markWorkoutStarted(dayId);
  };

  const askFinish = () => {
    if (summary.invalidCount > 0) {
      setShowInvalid(true);
      setError(t("log.fixValues"));
      return;
    }
    setError(null);
    setSheet(true);
  };

  const finish = () => {
    if (!dayId) return;
    if (preview) {
      setSheet(false);
      toast(t("common.previewNoSave"));
      return;
    }
    const fd = new FormData();
    fd.set("day_id", dayId);
    fd.set("entries", JSON.stringify(entries));
    fd.set("rpe", values.rpe);
    fd.set("note", values.sessionNote);
    fd.set("started_at", String(getWorkoutStartedAt(dayId) ?? ""));
    startTransition(async () => {
      const res = await finishWorkoutAction({ error: null }, fd);
      if (res.error) {
        setError(res.error);
        setSheet(false);
        return;
      }
      clearWorkoutDraft();
      clearWorkoutStarted();
      setSheet(false);
      router.refresh();
    });
  };

  const total = exercises.length;
  const kicker = planName ? t("today.trainingPlan", { name: planName }) : t("today.nextWorkout");

  return (
    <Card pad={20}>
      <p className={s.kicker}>{kicker}</p>
      <h2 className={s.title}>{session.title}</h2>
      {session.focus && <p className={s.itemMeta}>{session.focus}</p>}
      {!started && (
        <p className={s.itemMeta} style={{ marginTop: 4 }}>
          {[t("today.exercises", { count: total }), session.durationLabel].filter(Boolean).join(" · ")}
        </p>
      )}

      {totalSets > 0 && (
        <div className={s.progress}>
          <Ticks fill total={totalSets} done={started ? doneSets : 0} label={t("log.setsDone", { done: started ? doneSets : 0, total: totalSets })} />
          <span className={s.progressText}>{t("log.ofSets", { done: started ? doneSets : 0, total: totalSets })}</span>
        </div>
      )}

      {!started ? (
        <>
          <ul className={s.list}>
            {exercises.map((ex) => (
              <li key={ex.idx} className={s.item}>
                <div>
                  <p className={s.itemName}>{ex.name}</p>
                  <p className={s.itemMeta}>{planMeta(ex)}</p>
                </div>
                {ex.plannedSets > 0 && <Ticks size="sm" total={ex.plannedSets} done={0} label={t("log.plannedSets", { count: ex.plannedSets })} />}
              </li>
            ))}
          </ul>
          {dayId && storedStarted !== "unknown" && (
            <div className={s.cta}>
              <Button block onClick={begin}>
                {t("today.start")}
              </Button>
            </div>
          )}
          {planSwitch && <div className={s.cta}>{planSwitch}</div>}
        </>
      ) : (
        <div style={{ marginTop: 16 }}>
          <ExerciseSets exercises={exercises} values={values} onChange={setValues} showInvalid={showInvalid} checkable hints={hints} />
          <FloatingBar label={t("log.finish")}>
            {dayId && <Elapsed dayId={dayId} bare />}
            <Button onClick={askFinish} busy={pending}>
              {pending ? t("log.saving") : t("log.finish")}
            </Button>
          </FloatingBar>
          {error && (
            <p className={s.error} role="alert">
              {error}
            </p>
          )}
        </div>
      )}

      <Sheet open={sheet} onClose={() => setSheet(false)} title={t("log.confirmTitle")} closeLabel={t("common.close")}>
        <div className={s.sheetStack}>
          {summary.nothingLogged ? (
            <p className={s.warn}>{t("log.nothingLogged")}</p>
          ) : (
            <>
              <p className={s.hintLine} style={{ marginTop: 0 }}>
                {t("log.confirmBody")}
              </p>
              {emptyNames.length > 0 && <p className={s.warn}>{t("log.notLogged", { names: emptyNames.join(", ") })}</p>}
            </>
          )}
          <div>
            <p style={{ fontSize: 14, fontWeight: 500, marginBottom: 8 }}>{t("log.rpeTitle")}</p>
            <div className={s.rpeRow} role="radiogroup" aria-label={t("log.rpeTitle")}>
              {Array.from({ length: 10 }, (_, n) => String(n + 1)).map((n) => (
                <ChoiceTile key={n} compact mode="single" selected={values.rpe === n} onSelect={() => setValues({ ...values, rpe: values.rpe === n ? "" : n })} title={n} />
              ))}
            </div>
            <p className={s.itemMeta} style={{ marginTop: 6 }}>
              {t("log.rpeHint")}
            </p>
          </div>
          <Textarea label={t("log.sessionNote")} value={values.sessionNote} maxLength={1000} onChange={(e) => setValues({ ...values, sessionNote: e.target.value })} />
          <div className={s.sheetActions}>
            <Button variant="secondary" onClick={() => setSheet(false)}>
              {t("log.continue")}
            </Button>
            <Button onClick={finish} busy={pending}>
              {t("log.yesFinish")}
            </Button>
          </div>
        </div>
      </Sheet>
    </Card>
  );
}

function Elapsed({ dayId, bare }: { dayId: string; bare?: boolean }) {
  const t = useK();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const at = getWorkoutStartedAt(dayId);
  if (now == null || at == null) return null;
  const sec = Math.max(0, Math.floor((now - at) / 1000));
  const mm = String(Math.floor(sec / 60)).padStart(2, "0");
  const ss = String(sec % 60).padStart(2, "0");
  return <p className={s.elapsed} style={bare ? { margin: 0 } : undefined}>{t("log.elapsed", { time: `${mm}:${ss}` })}</p>;
}

/* ---------------- hotový tréning ---------------- */

export function DoneCard({
  title,
  kicker,
  logId,
  editableUntil,
  completedAt,
  rpe,
  note,
  logged,
  compare,
  exercises,
  preview,
  collapsed,
}: {
  title: string;
  kicker: string;
  logId: string | null;
  editableUntil: string | null;
  completedAt: string | null;
  rpe: number | null;
  note: string | null;
  logged: LoggedExercise[] | null;
  compare: TodaySession["compare"];
  exercises: PortalExercise[];
  preview: boolean;
  collapsed?: boolean;
}) {
  const t = useK();
  const locale = useIntlLocale();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(!collapsed);
  const [edit, setEdit] = useState(false);
  const [values, setValues] = useState<WorkoutFormValues | null>(null);
  const [showInvalid, setShowInvalid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const editable = Boolean(logId) && isStillEditable(editableUntil);
  const cmp = compare && compare.exercises.length > 0 ? compare : null;
  const stats = cmp ? workoutStats(cmp.exercises) : null;
  const timeLabel = completedAt ? new Date(completedAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) : null;
  const untilLabel = editableUntil ? new Date(editableUntil).toLocaleString(locale, { weekday: "short", hour: "2-digit", minute: "2-digit" }) : null;
  const fmt = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 2 });
  const openedRef = useRef(false);

  const openEdit = () => {
    setValues(formValuesFromLog(exercises, logged ?? [], rpe, note));
    setError(null);
    setShowInvalid(false);
    setEdit(true);
  };

  const save = () => {
    if (!values || !logId) return;
    const { summary, entries } = buildEntriesPayload(exercises, values);
    if (summary.invalidCount > 0) {
      setShowInvalid(true);
      setError(t("log.fixValues"));
      return;
    }
    if (preview) {
      setEdit(false);
      toast(t("common.previewNoSave"));
      return;
    }
    startTransition(async () => {
      const res = await updateWorkoutLogAction({ logId, entries: JSON.stringify(entries), rpe: values.rpe, note: values.sessionNote });
      if (res.error) {
        setError(res.error);
        return;
      }
      setEdit(false);
      router.refresh();
    });
  };

  void openedRef;
  return (
    <Card pad={20}>
      <p className={s.kicker}>{[kicker, timeLabel].filter(Boolean).join(" · ")}</p>
      <h2 className={s.title}>{title}</h2>
      {stats && (
        <div className={s.stats}>
          <div className={s.stat}>
            <span className={s.statNum}>
              {stats.exercisesDone}/{stats.exercisesTotal}
            </span>
            <span className={s.statLabel}>{t("done.exercises")}</span>
          </div>
          <div className={s.stat}>
            <span className={s.statNum}>{stats.sets}</span>
            <span className={s.statLabel}>{t("done.sets")}</span>
          </div>
          <div className={s.stat}>
            <span className={s.statNum}>{stats.volumeKg > 0 ? fmt(stats.volumeKg) : "–"}</span>
            <span className={s.statLabel}>{t("done.volume")}</span>
          </div>
        </div>
      )}
      {(rpe != null || note) && (
        <p className={s.hintLine}>{[rpe != null ? t("done.rpe", { rpe }) : "", note ?? ""].filter(Boolean).join(" · ")}</p>
      )}

      <div className={s.cta} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Button variant="secondary" size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? t("done.hide") : t("done.show")}
        </Button>
        {editable && (
          <Button variant="ghost" size="sm" onClick={openEdit}>
            <Icon name="template" size={16} />
            {t("done.edit")}
          </Button>
        )}
      </div>
      {editable && untilLabel && <p className={s.itemMeta}>{t("done.editUntil", { when: untilLabel })}</p>}

      {open && cmp && (
        <div style={{ marginTop: 12 }}>
          {cmp.exercises.map((ex) => (
            <div key={ex.key} className={s.doneRow}>
              <p className={s.itemName}>{ex.name}</p>
              {ex.status === "skipped" ? (
                <p className={s.skipped}>{t("done.skipped")}</p>
              ) : (
                <div className={s.doneSets}>
                  {ex.rows
                    .filter((r) => r.actual)
                    .map((r) => {
                      const a = r.actual!;
                      const main = a.reps != null ? `${a.reps}` : a.durationS != null ? `${a.durationS} s` : "–";
                      return (
                        <span key={r.index} className={s.setChip}>
                          {a.weight != null && a.weight > 0 ? `${main} × ${fmt(a.weight)} kg` : main}
                        </span>
                      );
                    })}
                </div>
              )}
              {ex.note && <p className={s.itemMeta}>{ex.note}</p>}
            </div>
          ))}
        </div>
      )}

      <Sheet open={edit} onClose={() => setEdit(false)} title={t("done.edit")} closeLabel={t("common.close")}>
        {values && (
          <div className={s.sheetStack}>
            <ExerciseSets exercises={exercises} values={values} onChange={setValues} showInvalid={showInvalid} />
            <div>
              <p style={{ fontSize: 14, fontWeight: 500, marginBottom: 8 }}>{t("log.rpeTitle")}</p>
              <div className={s.rpeRow} role="radiogroup" aria-label={t("log.rpeTitle")}>
                {Array.from({ length: 10 }, (_, n) => String(n + 1)).map((n) => (
                  <ChoiceTile key={n} compact mode="single" selected={values.rpe === n} onSelect={() => setValues({ ...values, rpe: values.rpe === n ? "" : n })} title={n} />
                ))}
              </div>
            </div>
            <Textarea label={t("log.sessionNote")} value={values.sessionNote} maxLength={1000} onChange={(e) => setValues({ ...values, sessionNote: e.target.value })} />
            {error && (
              <p className={s.error} role="alert">
                {error}
              </p>
            )}
            <div className={s.sheetActions}>
              <Button variant="secondary" onClick={() => setEdit(false)}>
                {t("common.cancel")}
              </Button>
              <Button onClick={save} busy={pending}>
                {t("done.save")}
              </Button>
            </div>
          </div>
        )}
      </Sheet>
    </Card>
  );
}

export function OtherDoneCards({ workouts, preview }: { workouts: TodayOtherWorkout[]; preview: boolean }) {
  const t = useK();
  return (
    <>
      {workouts.map((w) => (
        <DoneCard
          key={w.logId}
          title={w.title}
          kicker={w.fromOtherPlan && w.planName ? t("today.otherPlan", { name: w.planName }) : t("today.doneToday")}
          logId={w.logId}
          editableUntil={w.editableUntil}
          completedAt={w.completedAt}
          rpe={w.rpe}
          note={w.note}
          logged={w.loggedExercises}
          compare={w.compare}
          exercises={w.exercises}
          preview={preview}
          collapsed
        />
      ))}
    </>
  );
}
