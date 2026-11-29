import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { groupComments, isMissingTable, toComment, type LogComments } from "@/lib/workouts/comments";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export interface LoadedComments {
  /** false = tabuľka neexistuje (migrácia 0092 nespustená) → komentárové UI sa skryje */
  available: boolean;
  byLog: Record<string, LogComments>;
}

/**
 * Komentáre k daným záznamom tréningu (RLS: tréner vidí svoje, klient svoje). Akákoľvek chyba
 * dopytu = „žiadne komentáre“, appka nikdy nespadne; `available: false` len pri chýbajúcej tabuľke.
 */
export async function loadLogComments(supabase: Supabase, logIds: string[]): Promise<LoadedComments> {
  const ids = [...new Set(logIds.filter(Boolean))];
  if (ids.length === 0) return { available: true, byLog: {} };
  const { data, error } = await supabase
    .from("workout_log_comments")
    .select("id, workout_log_id, exercise_key, body, created_at, updated_at, seen_at")
    .in("workout_log_id", ids);
  if (error) {
    if (!isMissingTable(error)) console.error("loadLogComments:", error.code, error.message);
    return { available: !isMissingTable(error), byLog: {} };
  }
  return { available: true, byLog: groupComments((data ?? []).map(toComment)) };
}
