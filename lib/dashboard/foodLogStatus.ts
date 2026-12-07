import type { SupabaseClient } from "@supabase/supabase-js";
import { withColumnFallback } from "@/lib/columnFallback";

// "Nezapisuje stravu" = klient má od trénera zverejnený jedálniček ALEBO makro cieľ, ale posledný zápis jedla
// (alebo pridelenie jedálnička / makier, ak ešte nezapisoval vôbec) je aspoň NO_FOOD_LOG_THRESHOLD_DAYS dozadu.
// Analógia meškania v tréningu (lateStatus.ts). Dátumová logika je čistá funkcia (foodLogStatusFrom, unit test
// e2e/attention-strava.spec.ts), dopyt ju len nakŕmi.
export const NO_FOOD_LOG_THRESHOLD_DAYS = 5;

export interface FoodLogStatus {
  /** počet dní od referenčného dátumu */
  days: number;
  /** dátum (YYYY-MM-DD), od ktorého sa počíta — súčasť kľúča skrytia (nový zápis ho posunie) */
  since: string;
  /** posledný zápis jedla (YYYY-MM-DD), null = ešte nezapisoval */
  lastLogOn: string | null;
}

/**
 * Čistý výpočet. `lastLogOn` = posledný eaten_on, `assignedAt` = dátumy (ISO), kedy klient dostal zverejnený trénerov
 * jedálniček / makrá. Referencia = najnovší z nich: nový jedálniček či makrá dajú klientovi lehotu od nuly.
 * Bez jedálnička aj bez makier (assignedAt prázdne) nie je čo zapisovať → null.
 */
export function foodLogStatusFrom(
  input: { lastLogOn: string | null; assignedAt: readonly string[] },
  nowMs: number,
): FoodLogStatus | null {
  if (input.assignedAt.length === 0) return null;
  const candidates = [...input.assignedAt, ...(input.lastLogOn ? [input.lastLogOn] : [])]
    .map((d) => ({ d, ms: Date.parse(d) }))
    .filter((c) => Number.isFinite(c.ms));
  if (candidates.length === 0) return null;
  const ref = candidates.reduce((a, b) => (b.ms > a.ms ? b : a));
  return {
    days: Math.max(0, Math.floor((nowMs - ref.ms) / 86_400_000)),
    since: ref.d.slice(0, 10),
    lastLogOn: input.lastLogOn ? input.lastLogOn.slice(0, 10) : null,
  };
}

/** Klienti, ktorí zapisujú stravu málo — len tí s trénerovým jedálničkom/makrami; riadok vždy len pre nich. */
export async function getFoodLogStatusByClient(
  supabase: SupabaseClient,
  trainerId: string,
  clientIds: string[],
): Promise<Map<string, FoodLogStatus>> {
  const out = new Map<string, FoodLogStatus>();
  if (clientIds.length === 0) return out;

  // Len NAJNOVŠÍ zápis a NAJNOVŠÍ zverejnený trénerov jedálniček na klienta (embed s limitom) — ako lateStatus.ts.
  // Explicitná FK pri meal_plans: clients má aj active_meal_plan_id → meal_plans (0067). published_at (0101) pred
  // migráciou chýba → fallback na created_at.
  const { res } = await withColumnFallback(
    ["id, food_logs(eaten_on), nutrition_profiles(trainer_id, created_at), meal_plans!meal_plans_client_id_fkey(published_at, created_at)",
     "id, food_logs(eaten_on), nutrition_profiles(trainer_id, created_at), meal_plans!meal_plans_client_id_fkey(created_at)"],
    (cols) =>
      supabase
        .from("clients")
        .select(cols)
        .in("id", clientIds)
        .order("eaten_on", { referencedTable: "food_logs", ascending: false })
        .limit(1, { referencedTable: "food_logs" })
        .eq("meal_plans.published", true)
        // vlastný jedálniček klienta (0067, trainer_id null) nie je trénerov
        .not("meal_plans.trainer_id", "is", null)
        .order("created_at", { referencedTable: "meal_plans", ascending: false })
        .limit(1, { referencedTable: "meal_plans" }),
  );
  const rows = (res.data ?? []) as unknown as {
    id: string;
    food_logs: { eaten_on: string }[] | null;
    nutrition_profiles: { trainer_id: string | null; created_at: string } | { trainer_id: string | null; created_at: string }[] | null;
    meal_plans: { published_at?: string | null; created_at: string }[] | null;
  }[];

  const now = Date.now();
  for (const r of rows) {
    const plan = r.meal_plans?.[0];
    const profRaw = r.nutrition_profiles;
    const prof = Array.isArray(profRaw) ? profRaw[0] : profRaw;
    const assignedAt: string[] = [];
    if (plan) assignedAt.push(plan.published_at ?? plan.created_at);
    if (prof && prof.trainer_id === trainerId) assignedAt.push(prof.created_at);
    const status = foodLogStatusFrom({ lastLogOn: r.food_logs?.[0]?.eaten_on ?? null, assignedAt }, now);
    if (status) out.set(r.id, status);
  }
  return out;
}
