// Komentáre trénera k tréningom prihláseného klienta (migrácia 0092) — číta ich PortalCommentsProvider
// po hydratácii (nie vo layoute: žiadny dopyt navyše pri každej navigácii v portáli).
// Chyba / chýbajúca tabuľka = `available: false` a prázdny zoznam, nikdy 500.

import { NextResponse } from "next/server";
import { createClient, getMyClient, getUser } from "@/lib/supabase/server";
import { loadClientBranding } from "@/lib/branding/portal";
import { isMissingTable, toComment, type WorkoutComment } from "@/lib/workouts/comments";

export interface PortalCommentsPayload {
  available: boolean;
  /** značka alebo meno trénera; null = „od trénera“ */
  author: string | null;
  comments: WorkoutComment[];
}

const EMPTY: PortalCommentsPayload = { available: false, author: null, comments: [] };

export async function GET() {
  const {
    data: { user },
  } = await getUser();
  if (!user) return NextResponse.json(EMPTY);
  const supabase = await createClient();
  const { data: client } = await getMyClient(user.id);
  if (!client) return NextResponse.json(EMPTY);

  const { data, error } = await supabase
    .from("workout_log_comments")
    .select("id, workout_log_id, exercise_key, body, created_at, updated_at, seen_at")
    .eq("client_id", client.id)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) {
    if (!isMissingTable(error)) console.error("portal comments:", error.code, error.message);
    return NextResponse.json(EMPTY);
  }
  const branding = await loadClientBranding();
  const trainer = (client as unknown as { trainer?: { full_name: string | null } | null }).trainer;
  const author = branding?.brandName?.trim() || trainer?.full_name?.trim() || null;
  return NextResponse.json({ available: true, author, comments: (data ?? []).map(toComment) } satisfies PortalCommentsPayload);
}
