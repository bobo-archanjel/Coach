"use server";

// Komentáre trénera k dokončenému tréningu klienta (migrácia 0092). Tréner NIKDY nemení hodnoty
// klienta (zámok 0048/0049) — komentár je samostatný riadok workout_log_comments.

import { revalidatePath } from "next/cache";
import { trainerBlock } from "@/lib/billing/server";
import { tErr } from "@/lib/i18n/serverErrors";
import { dbErr } from "@/lib/dbError";
import { createClient } from "@/lib/supabase/server";
import { isMissingTable, toComment, validateComment, type WorkoutComment } from "@/lib/workouts/comments";

export type CommentActionResult = { error: string; comment?: undefined } | { error: null; comment: WorkoutComment | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS = "id, workout_log_id, exercise_key, body, created_at, updated_at, seen_at";

/** Záznam je dokončený a patrí klientovi prihláseného trénera. */
async function ownCompletedLog(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, logId: string) {
  const { data: log } = await supabase
    .from("workout_logs")
    .select("id, client_id, status")
    .eq("id", logId)
    .maybeSingle();
  if (!log || log.status !== "completed") return null;
  const { data: client } = await supabase
    .from("clients")
    .select("id")
    .eq("id", log.client_id as string)
    .eq("trainer_id", userId)
    .maybeSingle();
  return client ? { clientId: client.id as string } : null;
}

function revalidateFor(clientId: string) {
  revalidatePath(`/dashboard/klienti/${clientId}`);
  revalidatePath("/dashboard/treningy/[planId]", "page");
  revalidatePath("/portal", "layout");
}

/** Uloží (vloží alebo upraví) komentár k celému tréningu (exerciseKey null) alebo ku cviku. */
export async function saveWorkoutCommentAction(
  logId: string,
  exerciseKey: string | null,
  body: string,
): Promise<CommentActionResult> {
  const blocked = await trainerBlock();
  if (blocked) return { error: blocked };
  if (typeof logId !== "string" || !UUID_RE.test(logId)) return { error: await tErr("comment.notFound") };
  const v = validateComment(body, exerciseKey);
  if (!v.ok) {
    return { error: await tErr(v.code === "empty" ? "comment.empty" : v.code === "tooLong" ? (exerciseKey ? "comment.tooLongExercise" : "comment.tooLong") : "comment.notFound") };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: await tErr("notSignedIn") };
  const own = await ownCompletedLog(supabase, user.id, logId);
  if (!own) return { error: await tErr("comment.notFound") };

  let q = supabase.from("workout_log_comments").select("id").eq("workout_log_id", logId);
  q = v.exerciseKey === null ? q.is("exercise_key", null) : q.eq("exercise_key", v.exerciseKey);
  const { data: existing, error: selErr } = await q.maybeSingle();
  if (selErr) return { error: isMissingTable(selErr) ? await tErr("comment.unavailable") : await dbErr(selErr, "saveWorkoutComment") };

  const res = existing
    ? await supabase.from("workout_log_comments").update({ body: v.body }).eq("id", existing.id as string).select(COLUMNS).maybeSingle()
    : await supabase
        .from("workout_log_comments")
        .insert({ workout_log_id: logId, trainer_id: user.id, client_id: own.clientId, exercise_key: v.exerciseKey, body: v.body })
        .select(COLUMNS)
        .maybeSingle();
  if (res.error) return { error: await dbErr(res.error, "saveWorkoutComment") };
  if (!res.data) return { error: await tErr("comment.notFound") };

  revalidateFor(own.clientId);
  return { error: null, comment: toComment(res.data) };
}

export async function deleteWorkoutCommentAction(logId: string, exerciseKey: string | null): Promise<CommentActionResult> {
  const blocked = await trainerBlock();
  if (blocked) return { error: blocked };
  if (typeof logId !== "string" || !UUID_RE.test(logId)) return { error: await tErr("comment.notFound") };
  const v = exerciseKey === null ? { ok: true as const, exerciseKey: null } : validateComment("x", exerciseKey);
  if (!v.ok) return { error: await tErr("comment.notFound") };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: await tErr("notSignedIn") };
  const own = await ownCompletedLog(supabase, user.id, logId);
  if (!own) return { error: await tErr("comment.notFound") };

  let q = supabase.from("workout_log_comments").delete().eq("workout_log_id", logId).eq("trainer_id", user.id);
  q = v.exerciseKey === null ? q.is("exercise_key", null) : q.eq("exercise_key", v.exerciseKey);
  const { error } = await q;
  if (error) return { error: await dbErr(error, "deleteWorkoutComment") };

  revalidateFor(own.clientId);
  return { error: null, comment: null };
}
