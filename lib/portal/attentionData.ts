// Dáta zvončeka upozornení KLIENTA (feature/AIupgrade, mirror lib/dashboard/
// attentionData.ts). GET route namiesto server action — rovnaký dôvod ako u
// trénera: načítava sa po hydratácii, pri fokuse/zmene trasy, nemá čakať vo
// fronte server actions spolu so zápismi (napr. odoslanie správy v chate).

import "server-only";
import { createClient, getUser } from "@/lib/supabase/server";
import { trainerAllowsCoach } from "@/lib/billing/server";
import { withColumnFallback } from "@/lib/columnFallback";
import { getActivePortalDismissals } from "@/lib/portal/dismissals";
import {
  applyPortalDismissals,
  apptDismissKey,
  mealDismissKey,
  mealEditDismissKey,
  macroDismissKey,
  highFiveDismissKey,
  commentDismissKey,
  COMMENT_WINDOW_DAYS,
  type AttentionComment,
  HIGH_FIVE_WINDOW_DAYS,
  planDismissKey,
  planEditDismissKey,
  aiCheckinDismissKey,
  AI_CHECKIN_WINDOW_DAYS,
  APPOINTMENT_REMINDER_HOURS,
  NEW_PLAN_WINDOW_DAYS,
  type PortalAttentionData,
} from "@/lib/portal/attention";

/** Koľko plánov sa načíta pred odfiltrovaním skrytých — skrytých nesmie byť dosť na to, aby zatienili nový plán. */
const PLAN_FETCH_LIMIT = 50;
/** Koľko plánov sa nakoniec ukáže (po odfiltrovaní skrytých). */
const PLAN_SHOW_LIMIT = 10;

const DEV_NO_SESSION = process.env.NODE_ENV === "development";

// DEV bez session (rovnaký princíp ako v lib/dashboard/attentionData.ts) — vzorové
// dáta, nech sa dá zvonček pozerať bez prihlásenia. V produkcii sa nikdy nepoužije.
// i18n-ignore-start — DEV náhľad (vymyslené dáta)
const PREVIEW_DATA: PortalAttentionData = {
  unread: 1,
  newPlans: [{ id: "p1", name: "Hypertrofia — 4 dni/týždeň", key: planDismissKey("p1") }],
  newMealPlans: [],
  appointments: [
    { id: "a1", title: "Konzultácia", startsAt: new Date(Date.now() + 20 * 3_600_000).toISOString(), key: apptDismissKey("a1", "") },
  ],
};
// i18n-ignore-end

/** `null` = nepodarilo sa načítať (UI ponechá posledný známy stav, nič nehlási). */
export async function loadPortalAttention(): Promise<PortalAttentionData | null> {
  const {
    data: { user },
  } = await getUser();
  if (!user) return DEV_NO_SESSION ? PREVIEW_DATA : null;

  const supabase = await createClient();

  const { data: client, error: clientErr } = await supabase
    .from("clients")
    .select("id, trainer_id, ended_at, last_proactive_checkin_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (clientErr) return null;
  if (!client) return { unread: 0, newPlans: [], newMealPlans: [], appointments: [] };

  const nowIso = new Date().toISOString();
  const reminderUntilIso = new Date(Date.now() + APPOINTMENT_REMINDER_HOURS * 3_600_000).toISOString();
  const newPlanSinceIso = new Date(Date.now() - NEW_PLAN_WINDOW_DAYS * 86_400_000).toISOString();

  const checkinAt = client.last_proactive_checkin_at as string | null;
  const recentCheckin = !!checkinAt && !client.ended_at && Date.parse(checkinAt) >= Date.now() - AI_CHECKIN_WINDOW_DAYS * 86_400_000;

  // Klient bez trénera chat nemá (Chat ukáže „Zatiaľ bez trénera“) — systémové správy
  // (napr. GDPR zmazanie/zrušenie) by sa ukazovali ako „neprečítané správy od trénera“,
  // ktoré nemá kde prečítať. Počítajú sa len pri prepojenom trénerovi.
  const noMessages = Promise.resolve({ data: [] as { sender: string }[], count: 0, error: null });
  const [{ data: unreadRows, count: unread, error: unreadErr }, plans, meals, appts, dismissed, fives, commentRows, macroRes, coachAllowed] = await Promise.all([
    client.trainer_id
      ? supabase
          .from("messages")
          .select("sender", { count: "exact" })
          .eq("client_id", client.id)
          .in("sender", ["trainer", "system"])
          .is("read_at", null)
          .limit(1000)
      : noMessages,
    // tréningové plány: rovnaký princíp ako jedálničky nižšie (0102; pred migráciou created_at)
    withColumnFallback(
      ["id, name, created_at, published_at, content_updated_at", "id, name, created_at"],
      (cols) => {
        const q = supabase.from("workout_plans").select(cols).eq("client_id", client.id).eq("published", true);
        return cols.includes("published_at")
          ? q.or(`published_at.gte.${newPlanSinceIso},content_updated_at.gte.${newPlanSinceIso}`).order("published_at", { ascending: false }).limit(PLAN_FETCH_LIMIT)
          : q.gte("created_at", newPlanSinceIso).order("created_at", { ascending: false }).limit(PLAN_FETCH_LIMIT);
      },
    ).then(({ res }) => res),
    // jedálničky: „nový“ = zverejnený v okne (published_at, 0101; pred migráciou created_at), „upravený“ =
    // content_updated_at v okne. Stĺpce 0101 pred migráciou chýbajú → fallback na created_at.
    withColumnFallback(
      ["id, name, created_at, published_at, content_updated_at", "id, name, created_at"],
      (cols) => {
        const q = supabase
          .from("meal_plans")
          .select(cols)
          .eq("client_id", client.id)
          .eq("published", true)
          // vlastný jedálniček (0067, trainer_id null) si klient vytvoril sám — nie je „nový“ pre neho
          .not("trainer_id", "is", null);
        return cols.includes("published_at")
          ? q.or(`published_at.gte.${newPlanSinceIso},content_updated_at.gte.${newPlanSinceIso}`).order("published_at", { ascending: false }).limit(PLAN_FETCH_LIMIT)
          : q.gte("created_at", newPlanSinceIso).order("created_at", { ascending: false }).limit(PLAN_FETCH_LIMIT);
      },
    ).then(({ res }) => res),
    supabase
      .from("appointments")
      .select("id, title, starts_at")
      .eq("client_id", client.id)
      .gte("starts_at", nowIso)
      .lte("starts_at", reminderUntilIso)
      .order("starts_at", { ascending: true }),
    getActivePortalDismissals(supabase, client.id),
    // high five od trénera (0078) — pred migráciou dopyt zlyhá a len sa vynechá
    supabase
      .from("high_fives")
      .select("id, client_achievements(kind, exercise_name)")
      .eq("client_id", client.id)
      .gte("created_at", new Date(Date.now() - HIGH_FIVE_WINDOW_DAYS * 86_400_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(10),
    // komentáre trénera k tréningom (0092) — nevidené; pred migráciou dopyt zlyhá a len sa vynechá
    supabase
      .from("workout_log_comments")
      .select("workout_log_id, updated_at, workout_logs(performed_on, plan_snapshot, workout_days(id, name, plan_id))")
      .eq("client_id", client.id)
      .is("seen_at", null)
      .gte("updated_at", new Date(Date.now() - COMMENT_WINDOW_DAYS * 86_400_000).toISOString())
      .order("updated_at", { ascending: false })
      .limit(30),
    // makro cieľ od trénera: len riadok, ktorý patrí AKTUÁLNEMU trénerovi, upravený v okne
    client.trainer_id
      ? supabase
          .from("nutrition_profiles")
          .select("calories_target, updated_at")
          .eq("client_id", client.id)
          .eq("trainer_id", client.trainer_id)
          .gte("updated_at", newPlanSinceIso)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    // AI Kouč sa ozval v okne a klient ho má dostupného (tarifa trénera)
    recentCheckin && client.trainer_id ? trainerAllowsCoach(client.trainer_id) : Promise.resolve(false),
  ]);
  if (unreadErr || plans.error || meals.error || appts.error) return null;

  const sinceMs = Date.parse(newPlanSinceIso);
  const { fresh: newPlans, edited: editedPlans } = splitPlans(plans.data as unknown as PlanRow[] | null, sinceMs, dismissed, planDismissKey, planEditDismissKey);
  const { fresh: newMealPlans, edited: editedMealPlans } = splitPlans(meals.data as unknown as PlanRow[] | null, sinceMs, dismissed, mealDismissKey, mealEditDismissKey);
  const macroRow = macroRes.error ? null : (macroRes.data as { calories_target: number | string; updated_at: string } | null);

  const view = applyPortalDismissals(
    {
      unread: unread ?? 0,
      unreadSystem: (unreadRows ?? []).filter((m) => m.sender === "system").length,
      newPlans,
      editedPlans,
      aiCheckin: coachAllowed && checkinAt ? { key: aiCheckinDismissKey(checkinAt) } : null,
      newMealPlans,
      editedMealPlans,
      macro: macroRow ? { caloriesTarget: Number(macroRow.calories_target) || 0, key: macroDismissKey(macroRow.updated_at) } : null,
      highFives: (fives.data ?? []).map((h) => {
        const a = (Array.isArray(h.client_achievements) ? h.client_achievements[0] : h.client_achievements) as
          | { kind: string; exercise_name: string | null }
          | null
          | undefined;
        return { id: h.id as string, key: highFiveDismissKey(h.id as string), exercise: a?.kind === "pr" ? (a.exercise_name ?? null) : null };
      }),
      comments: commentsFrom(commentRows.data),
      appointments: (appts.data ?? []).map((a) => ({
        id: a.id,
        title: a.title,
        startsAt: a.starts_at,
        key: apptDismissKey(a.id, a.starts_at),
      })),
    },
    dismissed,
  );
  // skryté sa odfiltrovali PRED orezaním — viac než PLAN_SHOW_LIMIT skrytých plánov nezatieni nový
  return { ...view, newPlans: view.newPlans.slice(0, PLAN_SHOW_LIMIT), editedPlans: (view.editedPlans ?? []).slice(0, PLAN_SHOW_LIMIT), newMealPlans: view.newMealPlans.slice(0, PLAN_SHOW_LIMIT), editedMealPlans: (view.editedMealPlans ?? []).slice(0, PLAN_SHOW_LIMIT) };
}

type PlanRow = { id: string; name: string; created_at: string; published_at?: string | null; content_updated_at?: string | null };

/** „Nový“ a „upravený“ plán / jedálniček z jedného dopytu; zverejnený a hneď upravený ukáže len „nový“. */
function splitPlans(
  rows: PlanRow[] | null,
  sinceMs: number,
  dismissed: ReadonlySet<string>,
  newKey: (id: string) => string,
  editKey: (id: string, updatedAtIso: string) => string,
) {
  const all = rows ?? [];
  const fresh = all
    .filter((p) => Date.parse(p.published_at ?? p.created_at) >= sinceMs)
    .map((p) => ({ id: p.id, name: p.name, key: newKey(p.id) }));
  const freshIds = new Set(fresh.filter((p) => !dismissed.has(p.key)).map((p) => p.id));
  const edited = all
    .filter((p) => p.content_updated_at && Date.parse(p.content_updated_at) >= sinceMs && !freshIds.has(p.id))
    .sort((a, b) => Date.parse(b.content_updated_at as string) - Date.parse(a.content_updated_at as string))
    .map((p) => ({ id: p.id, name: p.name, key: editKey(p.id, p.content_updated_at as string) }));
  return { fresh, edited };
}

type CommentRow = {
  workout_log_id: unknown;
  updated_at: unknown;
  workout_logs: unknown;
};

/** Jedno upozornenie na tréning (komentár k celému tréningu aj k cvikom = 1 položka, najnovšia úprava). */
function commentsFrom(rows: CommentRow[] | null | undefined): AttentionComment[] {
  const byLog = new Map<string, AttentionComment>();
  for (const r of rows ?? []) {
    const logId = r.workout_log_id as string;
    if (byLog.has(logId)) continue; // riadky sú od najnovšieho
    const raw = r.workout_logs as unknown;
    const log = (Array.isArray(raw) ? raw[0] : raw) as
      | { performed_on: string | null; plan_snapshot: { day_name?: string | null; plan_id?: string | null; day_id?: string | null } | null; workout_days: unknown }
      | null
      | undefined;
    const dayRaw = log?.workout_days as unknown;
    const day = (Array.isArray(dayRaw) ? dayRaw[0] : dayRaw) as { id: string; name: string | null; plan_id: string | null } | null | undefined;
    const planId = day?.plan_id ?? log?.plan_snapshot?.plan_id ?? null;
    const dayId = day?.id ?? null;
    byLog.set(logId, {
      logId,
      key: commentDismissKey(logId, r.updated_at as string),
      dayName: day?.name?.trim() || log?.plan_snapshot?.day_name?.trim() || log?.performed_on || "",
      href: planId && dayId ? `/portal/trening?plan=${encodeURIComponent(planId)}&day=${encodeURIComponent(dayId)}` : "/portal",
    });
  }
  return [...byLog.values()];
}
