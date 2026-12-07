import { redirect } from "next/navigation";
import { needsTermsConsent } from "@/lib/legal/terms";
import { trainerAllowsCoach } from "@/lib/billing/server";
import { loadBrandingForTrainer } from "@/lib/branding/server";
import { createClient, getMyClient, getProfile, getUser } from "@/lib/supabase/server";

/**
 * Auth guard + údaje navigácie portálu (layout /portal).
 * Portál je klientsky povrch: bez session → prihlásenie (/prihlasenie),
 * tréner → /dashboard.
 * Prázdne stavy (neprepojený klient, chýbajúci plán) rieši samotná obrazovka
 * cez lib/portal/data.ts.
 *
 * DEV výnimka: keď beží `next dev` a nie je session (napr. lokálne bez platných
 * Supabase kľúčov), guard neredirectuje — nech sa dá pozerať povrch cez
 * `/portal?preview=ok|unlinked|no_plan|error`. V produkcii je guard nepodmienený.
 */
const DEV_OPEN = process.env.NODE_ENV === "development";

export type PortalShell = {
  chatUnread: boolean;
  aiKoucVisible: boolean;
  /** celé meno klienta (profil, inak záznam klienta) — iniciála v hlavičke portálu */
  displayName: string | null;
  /** aktuálny tréner klienta (null = bez trénera) — z neho sa odvodí branding (Business) */
  trainerId: string | null;
};

export async function loadPortalShell(): Promise<PortalShell> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await getUser();

  if (!user) {
    if (!DEV_OPEN) redirect("/prihlasenie");
    return { chatUnread: false, aiKoucVisible: false, displayName: null, trainerId: null };
  }

  // Nezávislé dopyty — všetky tri naraz (predtým počet a klient čakali na profil,
  // round-trip navyše na KAŽDÚ navigáciu v portáli); redirect trénera až po nich.
  // getMyClient je request-cache-ovaný — stránka pod layoutom ho dostane zadarmo.
  const [{ data: profile }, { count }, { data: clientRow }] = await Promise.all([
    getProfile(user.id),
    // neprečítaná správa od trénera ALEBO systémová (napr. GDPR zmazanie, 0019) → bodka na tabe Chat
    supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .in("sender", ["trainer", "system"])
      .is("read_at", null),
    // AI Kouč len pre klientov s prideleným trénerom (dohodnuté v Kroku 4b).
    getMyClient(user.id),
  ]);

  if (profile?.role === "trainer") {
    redirect("/dashboard");
  }
  // bez súhlasu s aktuálnou verziou obchodných podmienok (0063) — najprv súhlas
  if (profile && needsTermsConsent(profile.terms_version)) {
    redirect("/prihlasenie/suhlas");
  }
  // Klient bez riadku v clients (napr. po zmazaní na jeho žiadosť, purge_deleted_clients) — hneď mu ho
  // dovytvor (nový riadok + kód, idempotentné), nech je portál použiteľný aj bez akcie, ktorá ho vytvára.
  // Aktuálny render ešte vidí null (memoizovaný dopyt), ďalšia navigácia už riadok má.
  if (!clientRow && profile?.role === "client") {
    await supabase.rpc("ensure_self_client");
  }
  const trainerId = clientRow?.trainer_id ?? null;
  // AI Kouč je funkcia tarify trénera (Pro/Business) — bez nej sa záložka skryje. Súbežne sa zahrieva značka trénera
  // (layout ju hneď potom potrebuje; request-cache + zdieľaný riadok predplatného = žiadny ďalší round-trip v layoute).
  const [aiKoucVisible] = await Promise.all([trainerId ? trainerAllowsCoach(trainerId) : false, loadBrandingForTrainer(trainerId)]);
  return {
    // bez trénera Chat neukazuje vlákno — bodka by svietila pre správy, ktoré sa nedajú otvoriť
    chatUnread: Boolean(trainerId) && (count ?? 0) > 0,
    aiKoucVisible,
    displayName: profile?.full_name ?? clientRow?.full_name ?? null,
    trainerId,
  };
}
