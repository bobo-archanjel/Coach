"use server";

// Klient si otvoril tréning s komentárom trénera → označí sa ako videný (0092, RPC
// mark_workout_comments_seen — klient nemá UPDATE právo na tabuľku).

import { createClient } from "@/lib/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function markWorkoutCommentsSeenAction(logId: string): Promise<{ ok: boolean }> {
  if (typeof logId !== "string" || !UUID_RE.test(logId)) return { ok: false };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false };
  const { error } = await supabase.rpc("mark_workout_comments_seen", { p_log_id: logId });
  return { ok: !error };
}
