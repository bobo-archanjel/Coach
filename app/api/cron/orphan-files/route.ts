// FitPilot — cron: súbory (logo, fotky, recepty) po zmazaných účtoch trénerov — lib/storage/orphanFiles.ts.
// Beží po nočnom čistení účtov v databáze (purge_deleted_trainers, 03:15 UTC). `?dry=1` nič nemaže, len vráti počty.
// Vercel Cron (vercel.json), `Authorization: Bearer ${CRON_SECRET}`. Idempotentné.

import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cronAuth";
import { tryCreateAdminClient } from "@/lib/supabase/admin";
import { purgeOrphanFiles } from "@/lib/storage/orphanFiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = tryCreateAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const dry = new URL(req.url).searchParams.get("dry") === "1";
  try {
    const result = await purgeOrphanFiles(admin, dry);
    return NextResponse.json({ ...result, dry }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("cron.orphan-files:", err instanceof Error ? err.message : "error");
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
