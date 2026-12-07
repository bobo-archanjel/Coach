import type { SupabaseClient } from "@supabase/supabase-js";
import { getActiveDismissals } from "./dismissals";
import { safetyDismissKey, SAFETY_WINDOW_DAYS } from "./attention";

// Upozornenia AI trénerovi na bolesť / zranenie / krízu klienta (správy sender='system', audience='trainer',
// lib/ai/healthFilter.ts). Do 12/2026 boli len vo vlákne — zvonček aj odznaky rátali iba správy od klienta,
// takže sa o nich tréner nemusel dozvedieť. messages.read_at sa použiť nedá: systémové správy ním označí
// ako prečítané klient. „Videné“ je preto skrytie (notification_dismissals) s kľúčom správy.

export interface SafetyAlert {
  id: string;
  clientId: string;
  crisis: boolean;
  key: string;
}

// i18n-ignore-start — pevné texty z DB (buildEscalationNoticeForTrainer / buildCrisisNoticeForTrainer)
const NOTICE_LIKE = "%AI asistent upozorňuje:%";
const CRISIS_TEXT = "možnú krízu";
// i18n-ignore-end

/** Nevidené upozornenia za SAFETY_WINDOW_DAYS dní, najnovšie prvé. Chyba dopytu = prázdno (a log). */
export async function getSafetyAlerts(supabase: SupabaseClient, trainerId: string, clientId?: string): Promise<SafetyAlert[]> {
  let query = supabase
    .from("messages")
    .select("id, client_id, body")
    .eq("trainer_id", trainerId)
    .eq("sender", "system")
    .eq("audience", "trainer")
    .like("body", NOTICE_LIKE)
    .gte("created_at", new Date(Date.now() - SAFETY_WINDOW_DAYS * 86_400_000).toISOString());
  if (clientId) query = query.eq("client_id", clientId);
  const [{ data, error }, dismissed] = await Promise.all([
    query.order("created_at", { ascending: false }).limit(200),
    getActiveDismissals(supabase, trainerId),
  ]);
  if (error) console.error("getSafetyAlerts:", error.message);
  return (data ?? [])
    .map((m) => ({
      id: m.id as string,
      clientId: m.client_id as string,
      // úvodzovka = citát klienta; krízové upozornenie správu nikdy necituje
      crisis: (m.body as string).split("„")[0].includes(CRISIS_TEXT),
      key: safetyDismissKey(m.id as string),
    }))
    .filter((a) => !dismissed.has(a.key));
}
