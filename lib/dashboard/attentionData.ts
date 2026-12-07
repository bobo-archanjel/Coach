// Dáta zvončeka upozornení trénera (feature/funkcionalita, presunuté v feature/faster-app
// zo server action do GET /api/dashboard/attention). Zbiera dáta z existujúcich zdrojov
// pravdy, nič nepočíta po svojom. RLS scopuje všetko na klientov/riadky tohto trénera;
// explicitné trainer_id filtre sú len pre istotu/index.

import "server-only";
import { createClient, getUser } from "@/lib/supabase/server";
import { getLateStatusByClient } from "@/lib/dashboard/lateStatus";
import { getFoodLogStatusByClient, NO_FOOD_LOG_THRESHOLD_DAYS } from "@/lib/dashboard/foodLogStatus";
import { getHealthDigest } from "@/lib/dashboard/healthDigest";
import { getActiveDismissals } from "@/lib/dashboard/dismissals";
import { getSafetyAlerts } from "@/lib/dashboard/safetyAlerts";
import { getTranslations } from "next-intl/server";
import { describeAchievement, loadAchievementsFeed } from "@/lib/gamification/trainerFeed";
import {
  APPOINTMENT_REMINDER_HOURS,
  applyDismissals,
  apptDismissKey,
  digestDismissKey,
  lateDismissKey,
  noFoodLogDismissKey,
  ownMacrosDismissKey,
  OWN_MACROS_WINDOW_DAYS,
  achievementDismissKey,
  ACHIEVEMENT_WINDOW_DAYS,
  type AttentionData,
} from "@/lib/dashboard/attention";

const DEV_NO_SESSION = process.env.NODE_ENV === "development";

// DEV bez session (rovnaký princíp ako DEV_OPEN v app/dashboard/layout.tsx): vzorové
// dáta, nech sa dá zvonček pozerať bez prihlásenia. V produkcii sa nikdy nepoužije.
// i18n-ignore-start — DEV náhľad (vymyslené dáta)
const PREVIEW_DATA: AttentionData = {
  unread: 3,
  unreadByClient: [
    { id: "p1", name: "Lucia K.", count: 2 },
    { id: "p3", name: "Ján N.", count: 1 },
  ],
  appointments: [
    {
      id: "a1",
      clientName: "Ján N.",
      title: "Konzultácia",
      startsAt: new Date(Date.now() + 20 * 3_600_000).toISOString(),
      key: apptDismissKey("a1"),
    },
  ],
  late: [
    { id: "p1", name: "Lucia K.", days: 9, key: lateDismissKey("p1", "2026-09-11") },
    { id: "p2", name: "Ohrozený Oto", days: 6, key: lateDismissKey("p2", "2026-09-14") },
  ],
  digest: { from: "watch", to: "risk", count: 2, key: digestDismissKey("2026-09-14") },
};
// i18n-ignore-end

/** `null` = nepodarilo sa načítať (UI ponechá posledný známy stav, nič nehlási). */
export async function loadAttention(): Promise<AttentionData | null> {
  const {
    data: { user },
  } = await getUser();
  if (!user) return DEV_NO_SESSION ? PREVIEW_DATA : null;

  const supabase = await createClient();

  // Meškanie potrebuje len zoznam klientov — reťazí sa priamo naň v tej istej dávke
  // (rovnako ako app/dashboard/page.tsx), nie až po dobehnutí všetkých štyroch dopytov.
  // Ukončená spolupráca / žiadosť o zmazanie nie je aktuálna starostlivosť —
  // rovnaké vylúčenie ako alert panel "meškanie" na /dashboard.
  const nowIso = new Date().toISOString();
  const reminderUntilIso = new Date(Date.now() + APPOINTMENT_REMINDER_HOURS * 3_600_000).toISOString();
  const [
    { clients, active, lateStatus, foodStatus, clientsErr },
    { data: unreadRows, error: unreadErr },
    { data: apptRows, error: apptErr },
    achievementRows,
    { count: leadsCount, error: leadsErr },
    { data: ownMacroRows, error: ownMacroErr },
    digest,
    dismissed,
    tGam,
    safetyAlerts,
  ] = await Promise.all([
    supabase
      .from("clients")
      .select("id, full_name, ended_at, deletion_requested_at")
      .eq("trainer_id", user.id)
      .then(async ({ data: clients, error }) => {
        const active = (clients ?? []).filter((c) => !c.ended_at && !c.deletion_requested_at);
        const lateStatus = await getLateStatusByClient(
          supabase,
          active.map((c) => c.id),
        );
        const foodStatus = await getFoodLogStatusByClient(
          supabase,
          user.id,
          active.map((c) => c.id),
        );
        return { clients: clients ?? [], active, lateStatus, foodStatus, clientsErr: error };
      }),
    // neprečítané správy po klientoch (meno vo zvončeku namiesto „od klientov“) — len client_id
    supabase.from("messages").select("client_id").eq("sender", "client").is("read_at", null).limit(1000),
    // termíny do 24 h — pripomienka deň vopred
    supabase
      .from("appointments")
      .select("id, client_id, title, starts_at")
      .eq("trainer_id", user.id)
      .gte("starts_at", nowIso)
      .lte("starts_at", reminderUntilIso)
      .order("starts_at", { ascending: true }),
    // úspechy klientov bez high five (rekord / odznak / výzva) — pred migráciou 0078 vráti prázdno
    loadAchievementsFeed(supabase, user.id, { onlyPending: true, days: ACHIEVEMENT_WINDOW_DAYS, limit: 30 }),
    // noví záujemcovia z verejnej stránky (0083, RLS: len vlastní) — pred migráciou dopyt zlyhá a len sa vynechá
    supabase.from("trainer_leads").select("id", { count: "exact", head: true }).eq("trainer_id", user.id).eq("status", "new"),
    // klient si nastavil / upravil vlastné makrá (0089; RLS: len riadky aktuálnych klientov tohto trénera) — pred migráciou dopyt zlyhá a len sa vynechá
    supabase
      .from("client_macro_goals")
      .select("client_id, calories_target, updated_at")
      .eq("active", true)
      .gte("updated_at", new Date(Date.now() - OWN_MACROS_WINDOW_DAYS * 86_400_000).toISOString())
      .order("updated_at", { ascending: false })
      .limit(50),
    getHealthDigest(supabase, user.id),
    getActiveDismissals(supabase, user.id),
    getTranslations("gamification"),
    getSafetyAlerts(supabase, user.id),
  ]);
  if (clientsErr || unreadErr) return null;

  const nameOf = new Map(clients.map((c) => [c.id, c.full_name as string]));
  const perClient = new Map<string, number>();
  for (const r of unreadRows ?? []) perClient.set(r.client_id, (perClient.get(r.client_id) ?? 0) + 1);
  const unreadByClient = [...perClient.entries()]
    .map(([id, count]) => ({ id, name: nameOf.get(id) ?? "Klient", count }))
    .sort((a, b) => b.count - a.count);
  // chyba termínov nezhodí celý zvonček — len sa neukážu
  const appointments = (apptErr ? [] : (apptRows ?? [])).map((a) => ({
    id: a.id as string,
    // null = vlastná udalosť trénera (0097)
    clientName: a.client_id ? (nameOf.get(a.client_id as string) ?? "Klient") : null,
    title: (a.title as string) || "Termín", // i18n-ignore — predvolený názov v DB (stĺpec NOT NULL)
    startsAt: a.starts_at as string,
    key: apptDismissKey(a.id as string),
  }));

  const achievements = achievementRows
    .map((r) => ({
      id: r.id,
      clientId: r.clientId,
      clientName: r.clientName,
      text: describeAchievement(r, tGam as never),
      key: achievementDismissKey(r.id),
    }))
    .filter((a) => a.text);

  const late = active
    .map((c) => ({ id: c.id, name: c.full_name, status: lateStatus.get(c.id) }))
    .filter((c): c is { id: string; name: string; status: NonNullable<typeof c.status> } => c.status?.tone === "late")
    .map((c) => ({ id: c.id, name: c.name, days: c.status.days, key: lateDismissKey(c.id, c.status.since) }))
    .sort((a, b) => b.days - a.days);

  const noFoodLog = active
    .map((c) => ({ id: c.id, name: c.full_name, status: foodStatus.get(c.id) }))
    .filter((c): c is { id: string; name: string; status: NonNullable<typeof c.status> } => !!c.status && c.status.days >= NO_FOOD_LOG_THRESHOLD_DAYS)
    .map((c) => ({ id: c.id, name: c.name, days: c.status.days, key: noFoodLogDismissKey(c.id, c.status.since) }))
    .sort((a, b) => b.days - a.days);

  // len aktuálni klienti (ukončená spolupráca / žiadosť o zmazanie nie je starostlivosť)
  const activeIds = new Set(active.map((c) => c.id));
  const ownMacros = ownMacroErr
    ? []
    : (ownMacroRows ?? [])
        .filter((r) => activeIds.has(r.client_id as string))
        .map((r) => ({
          id: r.client_id as string,
          name: nameOf.get(r.client_id as string) ?? "Klient", // i18n-ignore — rezerva, keď meno chýba
          caloriesTarget: Number(r.calories_target) || 0,
          key: ownMacrosDismissKey(r.client_id as string, r.updated_at as string),
        }));

  return applyDismissals(
    {
      safety: safetyAlerts.map((a) => ({ ...a, name: nameOf.get(a.clientId) ?? "Klient" })), // i18n-ignore — rezerva, keď meno chýba
      noFoodLog,
      ownMacros,
      unread: unreadRows?.length ?? 0,
      newLeads: leadsErr ? 0 : (leadsCount ?? 0),
      unreadByClient,
      appointments,
      achievements,
      late,
      digest: digest
        ? { from: digest.from, to: digest.to, count: digest.count, key: digestDismissKey(digest.weekStart) }
        : null,
    },
    dismissed,
  );
}
