"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PortalExercise } from "@/lib/portal/types";
import type { ExerciseHistory } from "@/lib/gamification/progression";
import { finishWorkoutAction, type ActionState } from "./actions";
import { publishWorkoutProgress } from "./workoutProgress";
import { findIncompleteSets, removeEmptyIncomplete } from "@/lib/workouts/incompleteSets";
import { IncompleteNotice, focusFirstIncomplete } from "./IncompleteNotice";
import styles from "./portal.module.css";
import {
  WORKOUT_STARTED_EVENT,
  clearWorkoutDraft,
  getWorkoutStartedAt,
  isWorkoutStarted,
  loadWorkoutDraft,
  markWorkoutStarted,
  saveWorkoutDraft,
} from "./workoutSession";
import {
  WorkoutSetsFields,
  buildEntriesPayload,
  workoutProgress,
  formExercises,
  plannedFormValues,
  type WorkoutFormValues,
} from "./WorkoutSetsFields";

const initialState: ActionState = { error: null };

const ArrowIcon = () => {
  return (
    <svg className={styles.startArrow} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 12h13M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

/** Zmena príznaku "tréning začatý" — markWorkoutStarted (event) alebo iný tab (storage). */
function subscribeStarted(onChange: () => void): () => void {
  window.addEventListener(WORKOUT_STARTED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(WORKOUT_STARTED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * "Začať tréning" je lokálny prepínač, ktorý rozbalí formulár skutočných hodnôt
 * (Fáza B) — pre každý cvik toľko riadkov sérií, koľko plánuje builder, s možnosťou
 * pridať/odobrať (WorkoutSetsFields). Pri "Ukončiť tréning" sa vyplnené riadky
 * serializujú do skrytého poľa a odošlú spolu s day_id. Po úspechu server
 * zrevaliduje /portal a session.kind sa zmení na "done" (viď lib/portal/data.ts).
 *
 * Rozpísané hodnoty sa priebežne ukladajú do localStorage (prežijú prepnutie tabu
 * aj refresh), polia prijímajú desatinnú čiarku a neplatné hodnoty zablokujú
 * ukončenie (lib/workouts/setInput.ts). Po ukončení sa hodnoty dajú ešte 24 h
 * opraviť cez "Upraviť hodnoty" (0049), potom je záznam zamknutý.
 */
export function LogWorkoutButton({
  dayId,
  exercises,
  hints,
}: {
  dayId: string;
  exercises: PortalExercise[];
  /** história cvikov dňa pre nápovedu „Minule … skús …“ a kontrolu rekordu (gamifikácia v2) */
  hints?: Record<string, ExerciseHistory>;
}) {
  const t = useTranslations("workout");
  const router = useRouter();
  // "Tréning začatý" čítame z localStorage UŽ pri prvom vykreslení (useSyncExternalStore),
  // nie až v useEffect — inak karta Dnes po "Začať tréning" v sekcii Tréning na okamih
  // ukázala tlačidlo "Začať tréning" a až potom formulár (záblesk). Na serveri a počas
  // hydratácie je stav "unknown" → neviditeľné tlačidlo rovnakej výšky, nič neposkočí.
  const storedStarted = useSyncExternalStore(
    subscribeStarted,
    () => (isWorkoutStarted(dayId) ? "yes" : "no"),
    () => "unknown",
  );
  // Záloha, keď localStorage nejde (súkromný režim) — klik aj tak formulár otvorí.
  const [localStarted, setLocalStarted] = useState(false);
  const started = localStarted || storedStarted === "yes";

  const signature = exercises.map((ex) => ex.entryId ?? ex.name).join("|");
  // Rozpísané hodnoty z localStorage hneď pri vytvorení stavu (na serveri vráti null).
  // Formulár sa počas hydratácie nevykresľuje ("unknown"), takže to nespôsobí nesúlad.
  const [values, setValues] = useState<WorkoutFormValues>(() => {
    const draft = loadWorkoutDraft(dayId, signature);
    return draft
      ? {
          rows: draft.rows,
          notes: draft.notes,
          rpe: draft.rpe,
          sessionNote: draft.sessionNote,
          added: draft.added,
          supersets: draft.supersets,
          order: draft.order,
          checked: draft.checked,
          collapsed: draft.collapsed,
        }
      : plannedFormValues(exercises); // hodnoty trénera — pri odcvičení podľa plánu netreba nič písať
  });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(finishWorkoutAction, initialState);
  const [showInvalid, setShowInvalid] = useState(false);
  // pokus o ukončenie s neúplnými sériami → scroll/fokus na prvú (po vykreslení rozbalených cvikov)
  const [attemptTick, setAttemptTick] = useState(0);
  useEffect(() => {
    if (attemptTick > 0) focusFirstIncomplete();
  }, [attemptTick]);

  // Esc zavrie potvrdenie (= "Pokračovať", nie "Ukončiť") — bezpečný default pre
  // klávesnicu, rovnaké správanie ako panel stopiek.
  useEffect(() => {
    if (!confirmOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmOpen]);

  // Rozpísané hodnoty priebežne do localStorage (prežijú prepnutie tabu aj refresh).
  useEffect(() => {
    if (!started) return;
    saveWorkoutDraft(dayId, { signature, ...values });
  }, [started, dayId, signature, values]);

  // Živý postup pre krúžok v hlavičke karty (odškrtnuté cviky / všetky vrátane pridaných).
  useEffect(() => {
    publishWorkoutProgress(started ? { dayId, ...workoutProgress(exercises, values) } : null);
  }, [started, dayId, exercises, values]);
  useEffect(() => () => publishWorkoutProgress(null), []);

  // Úspešné ukončenie → koncept už netreba (pri chybe ostáva, klient to skúsi znova).
  useEffect(() => {
    if (state !== initialState && !state.error) clearWorkoutDraft();
  }, [state]);

  const beginWorkout = () => {
    setLocalStarted(true);
    markWorkoutStarted(dayId); // zapíše príznak + emituje event pre WorkoutStopwatch
  };

  if (storedStarted === "unknown" && !localStarted) {
    // Server / hydratácia: stav ešte nepoznáme — rezervuj miesto, nič nesprávne neukazuj.
    return (
      <button type="button" className={`btn btn-primary ${styles.startBtn}`} style={{ visibility: "hidden" }} tabIndex={-1} aria-hidden="true">
        {t("start")}
        <ArrowIcon />
      </button>
    );
  }

  if (!started) {
    return (
      <button type="button" className={`btn btn-primary ${styles.startBtn}`} onClick={beginWorkout}>
        {t("start")}
        <ArrowIcon />
      </button>
    );
  }

  const { summary, entries } = buildEntriesPayload(exercises, values);
  const allExercises = formExercises(exercises, values);
  const emptyNames = summary.emptyExercises.map((i) => allExercises[i]?.name).filter(Boolean);

  // neúplné série (bez opakovaní / bez váhy pri cviku s váhou) — pred ukončením ich klient doplní alebo odstráni
  const incomplete = findIncompleteSets(allExercises, values.rows);
  const emptyIncomplete = incomplete.filter((s) => s.empty).length;

  const askFinish = () => {
    if (summary.invalidCount > 0 || incomplete.length > 0) {
      setShowInvalid(true);
      if (incomplete.length > 0) {
        // zbalený cvik s neúplnou sériou sa rozbalí, nech je pole vidieť
        const hidden = new Set(incomplete.map((s) => s.exIdx));
        setValues((v) => ({ ...v, collapsed: (v.collapsed ?? []).filter((i) => !hidden.has(i)) }));
        setAttemptTick((n) => n + 1);
      }
      return;
    }
    setConfirmOpen(true);
  };

  return (
    <form ref={formRef} action={formAction} className={styles.logForm} data-tour="workout-form">
      <input type="hidden" name="day_id" value={dayId} readOnly />
      <input type="hidden" name="entries" value={JSON.stringify(entries)} readOnly />
      <input type="hidden" name="rpe" value={values.rpe} readOnly />
      <input type="hidden" name="note" value={values.sessionNote} readOnly />
      {/* čas štartu pre „Tréning v číslach“ (server ho overí: 1–360 min) */}
      <input type="hidden" name="started_at" value={getWorkoutStartedAt(dayId) ?? ""} readOnly />

      <IncompleteNotice
        count={incomplete.length}
        attempted={showInvalid}
        emptyCount={emptyIncomplete}
        mode="finish"
        onRemoveEmpty={() => setValues((v) => ({ ...v, rows: removeEmptyIncomplete(v.rows, findIncompleteSets(formExercises(exercises, v), v.rows)) }))}
      />
      <WorkoutSetsFields exercises={exercises} values={values} onChange={setValues} showInvalid={showInvalid} checkable hints={hints} requireComplete />

      <button
        type="button"
        className={`btn btn-primary ${styles.startBtn}`}
        disabled={pending}
        onClick={askFinish}
        data-tour="workout-finish"
      >
        {pending ? t("saving") : t("finish")}
      </button>
      {showInvalid && summary.invalidCount > 0 && (
        <p role="alert" style={{ color: "var(--error)", fontSize: 12, marginTop: 8, textAlign: "center" }}>
          {t("fixValues")}
        </p>
      )}
      {state.error && (
        <p role="alert" data-testid="finish-error" style={{ color: "var(--error)", fontSize: 12, marginTop: 8, textAlign: "center" }}>
          {state.error}
        </p>
      )}
      {state.conflict && (
        // tréning je už zapísaný (iný tab) — hodnoty ostávajú vo formulári (aj v koncepte v prehliadači),
        // záznam si klient otvorí vlastným rozhodnutím
        <button type="button" className={styles.swBtnGhost} style={{ margin: "8px auto 0", display: "block" }} onClick={() => router.refresh()} data-testid="finish-conflict-refresh">
          {t("showLogged")}
        </button>
      )}

      {confirmOpen && (
        <>
          <button
            type="button"
            className={styles.swScrim}
            aria-label={t("close")}
            onClick={() => setConfirmOpen(false)}
          />
          <div className={styles.confirmPanel} role="alertdialog" aria-modal="true" aria-labelledby="finish-confirm-title">
            <p id="finish-confirm-title" className={styles.confirmTitle}>
              {t("confirmTitle")}
            </p>
            {summary.nothingLogged ? (
              <p className={`${styles.confirmBody} ${styles.confirmWarn}`}>
                {t("nothingLogged")}
              </p>
            ) : (
              <>
                <p className={styles.confirmBody}>
                  {t("confirmBody")}
                </p>
                {emptyNames.length > 0 && (
                  <p className={`${styles.confirmBody} ${styles.confirmWarn}`}>
                    {t("notLogged", { names: emptyNames.join(", ") })}
                  </p>
                )}
              </>
            )}
            <div className={styles.confirmActions}>
              <button type="button" className={styles.swBtnGhost} onClick={() => setConfirmOpen(false)}>
                {t("continue")}
              </button>
              <button
                type="button"
                className={styles.swBtnPrimary}
                onClick={() => {
                  setConfirmOpen(false);
                  formRef.current?.requestSubmit();
                }}
              >
                {t("yesFinish")}
              </button>
            </div>
          </div>
        </>
      )}
    </form>
  );
}
