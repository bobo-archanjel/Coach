import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getLateStatusByClient } from "@/lib/dashboard/lateStatus";
import { completionFromLogCounts } from "@/lib/dashboard/planCompletion";
import { resolveActivePlanId } from "@/lib/portal/activePlan";

/* Zoznam klientov trénera — kópia dopytov z app/dashboard/page.tsx (getCardStats + hlavný dopyt na `clients`,
   stav meškania, neprečítané správy). Zdieľa ho Prehľad aj Klienti. */

export type RosterClient = {
  id: string;
  fullName: string;
  goal: string | null;
  /** od kedy je klient s trénerom (paired_at, inak created_at) */
  since: string;
  unread: number;
  state: "active" | "ended" | "deleting";
  /** dátum natrvalo zmazania (len state="deleting") */
  purgeAt: string | null;
  /** dni bez tréningu; null = klient nemá priradený plán */
  daysSince: number | null;
  late: boolean;
  planCount: number;
  mealPlanCount: number;
  lastWorkoutDays: number | null;
  activePlan: { name: string; done: number; total: number } | null;
};

/** Grace period pred hard delete (0018_client_deletion.sql, pg_cron `purge_deleted_clients`). */
const DELETION_GRACE_DAYS = 30;

async function getCardStats(supabase: SupabaseClient, clientIds: string[]) {
  const plansByClient = new Map<string, { id: string; name: string; published: boolean; dayIds: string[]; days: { id: string; logCount: number }[] }[]>();
  const mealPlanCount = new Map<string, number>();
  if (clientIds.length === 0) return { plansByClient, mealPlanCount, completion: new Map() as ReturnType<typeof completionFromLogCounts> };
  const [{ data: planRows }, { data: mealRows }] = await Promise.all([
    supabase
      .from("workout_plans")
      .select("id, name, client_id, published, created_at, workout_days(id, workout_logs(count))")
      .in("client_id", clientIds)
      .is("edit_of", null)
      .order("created_at", { ascending: false }),
    supabase.from("meal_plans").select("client_id").in("client_id", clientIds),
  ]);
  for (const p of planRows ?? []) {
    const list = plansByClient.get(p.client_id as string) ?? [];
    const days = (p.workout_days as unknown as { id: string; workout_logs: { count: number }[] | null }[] | null) ?? [];
    list.push({
      id: p.id as string,
      name: p.name as string,
      published: Boolean(p.published),
      dayIds: days.map((d) => d.id),
      days: days.map((d) => ({ id: d.id, logCount: d.workout_logs?.[0]?.count ?? 0 })),
    });
    plansByClient.set(p.client_id as string, list);
  }
  for (const m of mealRows ?? []) mealPlanCount.set(m.client_id as string, (mealPlanCount.get(m.client_id as string) ?? 0) + 1);
  const completion = completionFromLogCounts([...plansByClient.values()].flat().filter((p) => p.published).map((p) => ({ id: p.id, days: p.days })));
  return { plansByClient, mealPlanCount, completion };
}

export async function loadRoster(supabase: SupabaseClient, userId: string): Promise<RosterClient[]> {
  const [{ clients, lateStatus, cards }, { data: unreadRows }] = await Promise.all([
    supabase
      .from("clients")
      .select("id, full_name, goal, created_at, paired_at, ended_at, deletion_requested_at, active_plan_id")
      .eq("trainer_id", userId)
      .order("created_at", { ascending: false })
      .then(async ({ data: clients }) => {
        const ids = (clients ?? []).map((c) => c.id as string);
        const [lateStatus, cards] = await Promise.all([getLateStatusByClient(supabase, ids), getCardStats(supabase, ids)]);
        return { clients: clients ?? [], lateStatus, cards };
      }),
    supabase.from("messages").select("client_id").eq("sender", "client").is("read_at", null),
  ]);
  const unread = new Map<string, number>();
  for (const r of unreadRows ?? []) unread.set(r.client_id as string, (unread.get(r.client_id as string) ?? 0) + 1);

  // aktívni hore, potom ukončená spolupráca, úplne dole klienti na zmazanie
  const ordered = [
    ...clients.filter((c) => !c.ended_at && !c.deletion_requested_at),
    ...clients.filter((c) => c.ended_at && !c.deletion_requested_at),
    ...clients.filter((c) => c.deletion_requested_at),
  ];

  return ordered.map((c) => {
    const pendingDeletion = Boolean(c.deletion_requested_at);
    const ended = Boolean(c.ended_at) && !pendingDeletion;
    const late = lateStatus.get(c.id as string);
    const plans = cards.plansByClient.get(c.id as string) ?? [];
    const activeId = resolveActivePlanId(c.active_plan_id as string | null, plans.filter((p) => p.published));
    const active = activeId ? plans.find((p) => p.id === activeId) : undefined;
    const completion = active ? cards.completion.get(active.id) : undefined;
    return {
      id: c.id as string,
      fullName: c.full_name as string,
      goal: (c.goal as string | null) ?? null,
      since: ((c.paired_at as string | null) ?? (c.created_at as string)) as string,
      unread: unread.get(c.id as string) ?? 0,
      state: pendingDeletion ? "deleting" : ended ? "ended" : "active",
      purgeAt: pendingDeletion ? new Date(new Date(c.deletion_requested_at as string).getTime() + DELETION_GRACE_DAYS * 86_400_000).toISOString() : null,
      daysSince: late ? late.days : null,
      late: late?.tone === "late" && !ended && !pendingDeletion,
      planCount: plans.length,
      mealPlanCount: cards.mealPlanCount.get(c.id as string) ?? 0,
      lastWorkoutDays: late?.lastWorkoutOn ? Math.max(0, Math.floor((Date.now() - new Date(late.lastWorkoutOn).getTime()) / 86_400_000)) : null,
      activePlan: active ? { name: active.name, done: completion?.completedDays ?? 0, total: completion?.totalDays ?? active.dayIds.length } : null,
    } satisfies RosterClient;
  });
}
