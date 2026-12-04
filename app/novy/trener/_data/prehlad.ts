import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToKey, dateKeyInTz } from "@/lib/calendar/month";
import { applyDismissals, type AttentionData } from "@/lib/dashboard/attention";
import { loadAttention } from "@/lib/dashboard/attentionData";
import { getActiveDismissals } from "@/lib/dashboard/dismissals";
import { loadRoster, type RosterClient } from "./roster";

/* Prehľad (zdroj: app/dashboard/page.tsx — zoznam klientov, meškanie, úspechy, upozornenia; týždenný graf je nový:
   dokončené tréningy z workout_logs podľa dní). „Naplánované“ = súčet dní aktívnych plánov klientov
   (plán s N dňami = N tréningov týždenne). */

export type WeekDay = { key: string; done: number; prev: number };

export type PrehladData = {
  roster: RosterClient[];
  attention: AttentionData | null;
  /** po, ut … ne aktuálneho týždňa (kľúče YYYY-MM-DD) */
  days: WeekDay[];
  todayKey: string;
  weekStartKey: string;
  weekEndKey: string;
  doneWeek: number;
  donePrevWeekSoFar: number;
  plannedWeek: number;
  /** tréningy tohto týždňa na klienta */
  weekByClient: Record<string, number>;
  unreadMessages: number;
  unreadClients: number;
};

/** Pondelok týždňa dňa `key` (YYYY-MM-DD). */
function mondayOf(key: string): string {
  const d = new Date(`${key}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return addDaysToKey(key, -dow);
}

export async function loadPrehlad(supabase: SupabaseClient, userId: string): Promise<PrehladData> {
  const todayKey = dateKeyInTz(new Date());
  const weekStartKey = mondayOf(todayKey);
  const weekEndKey = addDaysToKey(weekStartKey, 6);
  const prevStartKey = addDaysToKey(weekStartKey, -7);

  const [roster, attention, dismissed, { data: logs }, { data: unreadRows }] = await Promise.all([
    loadRoster(supabase, userId),
    loadAttention(),
    getActiveDismissals(supabase, userId),
    supabase
      .from("workout_logs")
      .select("client_id, performed_on")
      .eq("status", "completed")
      .gte("performed_on", prevStartKey)
      .lte("performed_on", weekEndKey)
      .limit(2000),
    supabase.from("messages").select("client_id").eq("sender", "client").is("read_at", null).limit(1000),
  ]);

  const done = new Map<string, number>();
  const prev = new Map<string, number>();
  const weekByClient: Record<string, number> = {};
  for (const l of logs ?? []) {
    const k = String(l.performed_on).slice(0, 10);
    if (k >= weekStartKey) {
      done.set(k, (done.get(k) ?? 0) + 1);
      weekByClient[l.client_id as string] = (weekByClient[l.client_id as string] ?? 0) + 1;
    } else prev.set(k, (prev.get(k) ?? 0) + 1);
  }
  const days: WeekDay[] = Array.from({ length: 7 }, (_, i) => {
    const key = addDaysToKey(weekStartKey, i);
    return { key, done: done.get(key) ?? 0, prev: prev.get(addDaysToKey(prevStartKey, i)) ?? 0 };
  });
  const doneWeek = days.reduce((a, d) => a + d.done, 0);
  // minulý týždeň len po rovnaký deň, nech je porovnanie férové
  const todayIdx = Math.max(0, days.findIndex((d) => d.key === todayKey));
  const donePrevWeekSoFar = days.slice(0, todayIdx + 1).reduce((a, d) => a + d.prev, 0);
  const plannedWeek = roster.filter((c) => c.state === "active" && c.activePlan).reduce((a, c) => a + (c.activePlan?.total ?? 0), 0);

  const unreadSet = new Set((unreadRows ?? []).map((r) => r.client_id as string));
  return {
    roster,
    attention: attention ? applyDismissals(attention, dismissed) : null,
    days,
    todayKey,
    weekStartKey,
    weekEndKey,
    doneWeek,
    donePrevWeekSoFar,
    plannedWeek,
    weekByClient,
    unreadMessages: unreadRows?.length ?? 0,
    unreadClients: unreadSet.size,
  };
}
