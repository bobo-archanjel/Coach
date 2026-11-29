// Odcvičené dni plánu na strane trénera — posledný dokončený zápis každého dňa ako
// plán vs. skutočnosť. Zdieľané detailom plánu (builder: zamknuté dni) aj reportom
// plánu (/dashboard/treningy/[planId]/report: karty cvikov pri odcvičených dňoch).

import type { createClient } from "@/lib/supabase/server";
import { compareLog, type CompletedCompare } from "@/lib/workouts/completed";
import type { LogComments } from "@/lib/workouts/comments";
import { loadLogComments } from "@/lib/workouts/commentsData";

/** Odcvičený deň (posledný záznam klienta) — v builderi zamknutý, ukáže plán vs. skutočnosť. */
export interface DoneDay {
  logId: string;
  completedAt: string;
  compare: CompletedCompare;
  /** celková náročnosť a poznámka klienta k tréningu (workout_logs.rpe / note) */
  rpe: number | null;
  note: string | null;
  /** klient hodnoty dodatočne opravil (24 h okno, 0049) */
  editedAt: string | null;
  /** komentáre trénera (0092); undefined = tabuľka ešte neexistuje → komentárové UI sa skryje */
  comments?: LogComments;
}

/**
 * Dokončené tréningy z tohto plánu (snapshot 0048), od najnovšieho. Plán má max. 14 dní,
 * každý sa odcvičí raz — limit 50 stačí aj s opakovaniami.
 */
export function fetchPlanLogs(supabase: Awaited<ReturnType<typeof createClient>>, planId: string) {
  return supabase
    .from("workout_logs")
    .select("id, workout_day_id, completed_at, performed_on, plan_snapshot, entries, rpe, note, edited_at")
    .eq("plan_snapshot->>plan_id", planId)
    .eq("status", "completed")
    .order("completed_at", { ascending: false })
    .limit(50);
}

type PlanLogRow = {
  id: unknown;
  workout_day_id: unknown;
  completed_at: unknown;
  performed_on: unknown;
  plan_snapshot: unknown;
  entries: unknown;
  rpe: unknown;
  note: unknown;
  edited_at: unknown;
};

/**
 * Posledný záznam každého dňa (logy sú od najnovšieho). Tréning zo zmazaného dňa
 * (workout_day_id null) sa tu neukáže — záznam ostáva v DB, napr. pre analytiku.
 */
export function buildDoneDays(logs: PlanLogRow[]): Record<string, DoneDay> {
  const doneDays: Record<string, DoneDay> = {};
  for (const log of logs) {
    const dayId = log.workout_day_id as string | null;
    if (!dayId || doneDays[dayId]) continue;
    doneDays[dayId] = {
      logId: log.id as string,
      completedAt: (log.completed_at as string | null) ?? `${log.performed_on as string}T12:00:00Z`,
      compare: compareLog(log.plan_snapshot, log.entries),
      rpe: (log.rpe as number | null) ?? null,
      note: (log.note as string | null) ?? null,
      editedAt: (log.edited_at as string | null) ?? null,
    };
  }
  return doneDays;
}

/** Doplní komentáre trénera (jeden dopyt); pri chýbajúcej migrácii 0092 ostanú `comments` nedefinované. */
export async function attachDoneComments(
  supabase: Awaited<ReturnType<typeof createClient>>,
  doneDays: Record<string, DoneDay>,
): Promise<Record<string, DoneDay>> {
  const days = Object.values(doneDays);
  if (days.length === 0) return doneDays;
  const { available, byLog } = await loadLogComments(supabase, days.map((d) => d.logId));
  if (!available) return doneDays;
  return Object.fromEntries(
    Object.entries(doneDays).map(([k, d]) => [k, { ...d, comments: byLog[d.logId] ?? { whole: null, byExercise: {} } }]),
  );
}

type ExerciseEntryLike = { entry_id?: string | null; exercise_name: string; load_kg?: number | null };

/** Dni plánu pre okno „Zopakovať s progresiou“ (ProgressionDialog). */
export const toProgressionDays = (days: { id: string; name: string; exercises: unknown }[]) =>
  days.map((d) => ({
    id: d.id,
    name: d.name,
    exercises: ((Array.isArray(d.exercises) ? d.exercises : []) as ExerciseEntryLike[]).map((e) => ({
      entryId: e.entry_id ?? null,
      name: e.exercise_name,
      loadKg: e.load_kg ?? null,
    })),
  }));
