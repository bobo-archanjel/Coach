"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId, useState, useTransition, type ReactNode } from "react";
import type { Locale } from "@/lib/i18n/locales";
import type { CompletedCompare } from "@/lib/workouts/completed";
import { formatCompletedDate } from "@/lib/workouts/completed";
import { charLength } from "@/lib/branding/validation";
import {
  EMPTY_LOG_COMMENTS,
  EXERCISE_COMMENT_MAX,
  WORKOUT_COMMENT_MAX,
  type LogComments,
  type WorkoutComment,
} from "@/lib/workouts/comments";
import { deleteWorkoutCommentAction, saveWorkoutCommentAction } from "@/app/dashboard/klienti/[id]/commentActions";
import { CompletedExercises } from "./CompletedExercises";
import styles from "./workoutComments.module.css";

export const BubbleIcon = ({ size = 14 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 17H11l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5Z"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinejoin="round"
    />
  </svg>
);

/** Pole s počítadlom + Uložiť / Zrušiť. */
function CommentField({
  initial,
  max,
  small,
  onSave,
  onCancel,
  error,
  pending,
  placeholder,
}: {
  initial: string;
  max: number;
  small?: boolean;
  onSave: (body: string) => void;
  onCancel: () => void;
  error: string | null;
  pending: boolean;
  placeholder: string;
}) {
  const t = useTranslations("components.workoutComments");
  const [value, setValue] = useState(initial);
  const id = useId();
  const len = charLength(value.trim());
  const over = len > max;
  return (
    <div className={styles.field}>
      <textarea
        id={id}
        className={`${styles.textarea} ${small ? styles.textareaSmall : ""}`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label={t("textareaAria")}
        aria-invalid={over || undefined}
        data-testid="comment-input"
        autoFocus
        rows={small ? 2 : 3}
      />
      <div className={styles.fieldFoot}>
        <span className={`${styles.counter} ${over ? styles.counterOver : ""}`} aria-live="polite">
          {t("counter", { count: len, max })}
        </span>
        <button type="button" className={styles.cancel} onClick={onCancel} disabled={pending}>
          {t("cancel")}
        </button>
        <button
          type="button"
          className={styles.save}
          onClick={() => onSave(value)}
          disabled={pending || len === 0 || over}
          data-testid="comment-save"
        >
          {pending ? t("saving") : t("save")}
        </button>
      </div>
      {error && (
        <p className={styles.error} role="alert" data-testid="comment-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** Uložený komentár: text + dátum + Upraviť / Zmazať (s potvrdením). */
function SavedComment({
  comment,
  onEdit,
  onDelete,
  pending,
  error,
  children,
}: {
  comment: WorkoutComment;
  onEdit: () => void;
  onDelete: () => void;
  pending: boolean;
  error: string | null;
  children?: ReactNode;
}) {
  const t = useTranslations("components.workoutComments");
  const locale = useLocale() as Locale;
  const [confirming, setConfirming] = useState(false);
  const edited = comment.updatedAt !== comment.createdAt;
  return (
    <>
      {children}
      <p className={styles.body} data-testid="comment-body">
        {comment.body}
      </p>
      <p className={styles.meta}>
        {formatCompletedDate(comment.createdAt, locale)}
        {edited && <> · {t("edited")}</>}
      </p>
      {confirming ? (
        <div className={styles.confirm} role="alertdialog" aria-label={t("confirmDelete")}>
          <span>{t("confirmDelete")}</span>
          <button
            type="button"
            className={`${styles.link} ${styles.linkDanger}`}
            onClick={() => {
              onDelete();
              setConfirming(false);
            }}
            disabled={pending}
            data-testid="comment-delete-confirm"
          >
            {t("confirmYes")}
          </button>
          <button type="button" className={styles.link} onClick={() => setConfirming(false)}>
            {t("confirmNo")}
          </button>
        </div>
      ) : (
        <div className={styles.actions}>
          <button type="button" className={styles.link} onClick={onEdit} disabled={pending} data-testid="comment-edit">
            {t("edit")}
          </button>
          <button
            type="button"
            className={`${styles.link} ${styles.linkDanger}`}
            onClick={() => setConfirming(true)}
            disabled={pending}
            data-testid="comment-delete"
          >
            {t("delete")}
          </button>
        </div>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** Jedno miesto komentára (celý tréning alebo cvik): prázdne → „+ Pridať“, uložené → text s akciami. */
function CommentSlot({
  logId,
  exerciseKey,
  comment,
  onChange,
}: {
  logId: string;
  exerciseKey: string | null;
  comment: WorkoutComment | null;
  onChange: (c: WorkoutComment | null) => void;
}) {
  const t = useTranslations("components.workoutComments");
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const isExercise = exerciseKey !== null;
  const max = isExercise ? EXERCISE_COMMENT_MAX : WORKOUT_COMMENT_MAX;

  const save = (body: string) =>
    start(async () => {
      setError(null);
      const res = await saveWorkoutCommentAction(logId, exerciseKey, body);
      if (res.error) return setError(res.error);
      onChange(res.comment ?? null);
      setEditing(false);
    });
  const del = () =>
    start(async () => {
      setError(null);
      const res = await deleteWorkoutCommentAction(logId, exerciseKey);
      if (res.error) return setError(res.error);
      onChange(null);
    });

  const field = (
    <CommentField
      initial={comment?.body ?? ""}
      max={max}
      small={isExercise}
      onSave={save}
      onCancel={() => {
        setEditing(false);
        setError(null);
      }}
      error={error}
      pending={pending}
      placeholder={isExercise ? t("placeholderExercise") : t("placeholder")}
    />
  );

  if (isExercise) {
    return (
      <div className={styles.exSlot} data-testid="exercise-comment-slot">
        {editing ? (
          field
        ) : comment ? (
          <div className={styles.exComment}>
            <SavedComment comment={comment} onEdit={() => setEditing(true)} onDelete={del} pending={pending} error={error}>
              <span className={styles.exCommentLabel}>
                <BubbleIcon size={12} /> {t("exerciseLabel")}
              </span>
            </SavedComment>
          </div>
        ) : (
          <button
            type="button"
            className={`${styles.addBtn} ${styles.addBtnSmall}`}
            onClick={() => setEditing(true)}
            data-testid="exercise-comment-add"
          >
            {t("addExercise")}
          </button>
        )}
      </div>
    );
  }

  return (
    <section className={styles.block} aria-label={t("title")} data-testid="workout-comment">
      <h3 className={styles.title}>
        <span className={styles.titleIcon}>
          <BubbleIcon />
        </span>
        {t("title")}
      </h3>
      {editing ? (
        <>
          {field}
          <p className={styles.hint}>{t("hint")}</p>
        </>
      ) : comment ? (
        <SavedComment comment={comment} onEdit={() => setEditing(true)} onDelete={del} pending={pending} error={error} />
      ) : (
        <button type="button" className={styles.addBtn} onClick={() => setEditing(true)} data-testid="workout-comment-add">
          {t("add")}
        </button>
      )}
    </section>
  );
}

/**
 * Odcvičený tréning pre trénera: blok „Komentár trénera“ + cviky s komentárom ku každému cviku.
 * `initial` undefined = komentáre nie sú dostupné (migrácia 0092 nespustená) → len cviky bez komentárov.
 */
export function TrainerLogComments({
  logId,
  initial,
  compare,
  headingLevel,
}: {
  logId: string;
  initial: LogComments | undefined;
  compare: CompletedCompare;
  headingLevel?: 2 | 3 | 4;
}) {
  const [comments, setComments] = useState<LogComments>(initial ?? EMPTY_LOG_COMMENTS);
  if (initial === undefined) {
    return compare.exercises.length > 0 ? (
      <CompletedExercises exercises={compare.exercises} hasPlan={compare.hasPlan} headingLevel={headingLevel} />
    ) : null;
  }
  const setWhole = (c: WorkoutComment | null) => setComments((p) => ({ ...p, whole: c }));
  const setEx = (key: string, c: WorkoutComment | null) =>
    setComments((p) => {
      const byExercise = { ...p.byExercise };
      if (c) byExercise[key] = c;
      else delete byExercise[key];
      return { ...p, byExercise };
    });
  return (
    <>
      <CommentSlot logId={logId} exerciseKey={null} comment={comments.whole} onChange={setWhole} />
      {compare.exercises.length > 0 && (
        <CompletedExercises
          exercises={compare.exercises}
          hasPlan={compare.hasPlan}
          headingLevel={headingLevel}
          renderExtra={(ex) => (
            <CommentSlot
              key={ex.key}
              logId={logId}
              exerciseKey={ex.key}
              comment={comments.byExercise[ex.key] ?? null}
              onChange={(c) => setEx(ex.key, c)}
            />
          )}
        />
      )}
    </>
  );
}
