// Komentáre trénera k dokončenému tréningu (migrácia 0092, workout_log_comments).
// Čistý modul (bez next/supabase) — zdieľaný serverovými akciami, UI aj testami.
// Tréner komentuje celý tréning alebo jeden cvik (exercise_key = CompareExercise.key);
// hodnoty klienta sa nikdy nemenia (zámok 0048/0049).

import { cleanMultiline, charLength } from "@/lib/branding/validation";

export const WORKOUT_COMMENT_MAX = 1000;
export const EXERCISE_COMMENT_MAX = 300;
export const EXERCISE_KEY_MAX = 80;

export interface WorkoutComment {
  id: string;
  logId: string;
  /** null = komentár k celému tréningu */
  exerciseKey: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
  seenAt: string | null;
}

/** Komentáre jedného záznamu tréningu. */
export interface LogComments {
  whole: WorkoutComment | null;
  byExercise: Record<string, WorkoutComment>;
}

export const EMPTY_LOG_COMMENTS: LogComments = { whole: null, byExercise: {} };

export type CommentErrorCode = "empty" | "tooLong" | "badKey";

export type CommentValidation =
  | { ok: true; body: string; exerciseKey: string | null }
  | { ok: false; code: CommentErrorCode };

/** exercise_key: null/prázdne = celý tréning; inak 1–80 znakov bez riadiacich znakov. */
export function cleanExerciseKey(raw: unknown): string | null | undefined {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string") return undefined;
  if (raw.length > EXERCISE_KEY_MAX || /[\u0000-\u001F\u007F]/.test(raw) || raw.trim() !== raw) return undefined;
  return raw;
}

export function validateComment(rawBody: unknown, rawKey: unknown): CommentValidation {
  const exerciseKey = cleanExerciseKey(rawKey);
  if (exerciseKey === undefined) return { ok: false, code: "badKey" };
  const body = cleanMultiline(rawBody);
  if (!body) return { ok: false, code: "empty" };
  const max = exerciseKey === null ? WORKOUT_COMMENT_MAX : EXERCISE_COMMENT_MAX;
  if (charLength(body) > max) return { ok: false, code: "tooLong" };
  return { ok: true, body, exerciseKey };
}

/** Postgres 42P01 / PostgREST PGRST205 — tabuľka ešte nie je vytvorená (migrácia 0092 nespustená). */
export const isMissingTable = (e: { code?: string; message?: string } | null | undefined) =>
  e?.code === "42P01" || e?.code === "PGRST205" || /workout_log_comments.*(does not exist|schema cache)/i.test(e?.message ?? "");

type CommentRow = {
  id: unknown;
  workout_log_id: unknown;
  exercise_key: unknown;
  body: unknown;
  created_at: unknown;
  updated_at: unknown;
  seen_at: unknown;
};

export function toComment(r: CommentRow): WorkoutComment {
  return {
    id: String(r.id),
    logId: String(r.workout_log_id),
    exerciseKey: typeof r.exercise_key === "string" ? r.exercise_key : null,
    body: String(r.body ?? ""),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at ?? r.created_at),
    seenAt: typeof r.seen_at === "string" ? r.seen_at : null,
  };
}

/** Rozdelí komentáre podľa záznamu tréningu. */
export function groupComments(comments: WorkoutComment[]): Record<string, LogComments> {
  const out: Record<string, LogComments> = {};
  for (const c of comments) {
    const g = (out[c.logId] ??= { whole: null, byExercise: {} });
    if (c.exerciseKey === null) g.whole = c;
    else g.byExercise[c.exerciseKey] = c;
  }
  return out;
}

export const commentCount = (c: LogComments | null | undefined) =>
  c ? (c.whole ? 1 : 0) + Object.keys(c.byExercise).length : 0;

export const hasUnseen = (c: LogComments | null | undefined) =>
  !!c && (!!c.whole && !c.whole.seenAt ? true : Object.values(c.byExercise).some((x) => !x.seenAt));
