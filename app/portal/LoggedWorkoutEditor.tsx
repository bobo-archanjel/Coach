"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import type { LoggedExercise, PortalExercise } from "@/lib/portal/types";
import { formatEditDeadline } from "@/lib/workouts/completed";
import { updateWorkoutLogAction } from "./actions";
import { WorkoutSetsFields, buildEntriesPayload, formExercises, formValuesFromLog, type WorkoutFormValues } from "./WorkoutSetsFields";
import { findIncompleteSets, removeEmptyIncomplete } from "@/lib/workouts/incompleteSets";
import { IncompleteNotice, focusFirstIncomplete } from "./IncompleteNotice";
import styles from "./portal.module.css";

/**
 * "Upraviť hodnoty" dokončeného tréningu — ten istý formulár ako pri ukončení,
 * predvyplnený uloženými hodnotami. Povolené 24 h po ukončení (0049); DB to
 * vynucuje, tu je termín len zobrazený. Používa karta Dnes (DoneWorkoutView)
 * aj sekcia Tréning pri odcvičenom dni.
 */
export function LoggedWorkoutEditor({
  logId,
  exercises,
  logged,
  rpe,
  note,
  editableUntil,
  onClose,
}: {
  logId: string;
  exercises: PortalExercise[];
  logged: LoggedExercise[];
  rpe: number | null;
  note: string | null;
  editableUntil: string;
  onClose: () => void;
}) {
  const t = useTranslations("workout");
  const locale = useLocale();
  const [values, setValues] = useState<WorkoutFormValues>(() => formValuesFromLog(exercises, logged, rpe, note));
  const [showInvalid, setShowInvalid] = useState(false);
  const [attemptTick, setAttemptTick] = useState(0);
  useEffect(() => {
    if (attemptTick > 0) focusFirstIncomplete();
  }, [attemptTick]);
  // cvik bez pôvodného zápisu má len prázdne riadky podľa plánu — tie sa za neúplné nepočítajú
  const [untouched] = useState<ReadonlySet<number>>(
    () => new Set(Object.entries(values.rows).filter(([, list]) => list.every((r) => !r.reps.trim() && !r.weight.trim())).map(([k]) => Number(k))),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const { summary, entries } = buildEntriesPayload(exercises, values);

  const allExercises = formExercises(exercises, values);
  const incomplete = findIncompleteSets(allExercises, values.rows, { ignoreEmptyFor: untouched });

  const save = () => {
    if (summary.invalidCount > 0 || incomplete.length > 0) {
      setShowInvalid(true);
      if (incomplete.length > 0) setAttemptTick((n) => n + 1);
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await updateWorkoutLogAction({
        logId,
        entries: JSON.stringify(entries),
        rpe: values.rpe,
        note: values.sessionNote,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      // updateWorkoutLogAction revaliduje /portal — nové hodnoty prídu v jej odpovedi;
      // router.refresh() navyše by stránku zo servera vykreslil ešte raz.
      onClose();
    });
  };

  return (
    <div className={styles.logForm}>
      <p className={styles.editDeadline}>{t("editDeadline", { deadline: formatEditDeadline(editableUntil, undefined, locale) })}</p>

      <IncompleteNotice
        count={incomplete.length}
        attempted={showInvalid}
        emptyCount={incomplete.filter((s) => s.empty).length}
        mode="save"
        onRemoveEmpty={() => setValues((v) => ({ ...v, rows: removeEmptyIncomplete(v.rows, findIncompleteSets(formExercises(exercises, v), v.rows, { ignoreEmptyFor: untouched })) }))}
      />
      <WorkoutSetsFields exercises={exercises} values={values} onChange={setValues} showInvalid={showInvalid} requireComplete ignoreEmptyFor={untouched} />

      <div className={styles.editActions}>
        <button type="button" className={styles.swBtnGhost} onClick={onClose} disabled={pending}>
          {t("cancel")}
        </button>
        <button type="button" className={styles.swBtnPrimary} onClick={save} disabled={pending}>
          {pending ? t("saving") : t("saveChanges")}
        </button>
      </div>
      {showInvalid && summary.invalidCount > 0 && (
        <p role="alert" className={styles.editError}>
          {t("fixValues")}
        </p>
      )}
      {error && <p className={styles.editError}>{error}</p>}
    </div>
  );
}
