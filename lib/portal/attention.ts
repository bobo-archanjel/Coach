// FitPilot — zvonček upozornení pre KLIENTA (feature/AIupgrade). Doteraz mal
// túto funkciu len tréner (lib/dashboard/attention.ts, 0035) — klient mal len
// bodku na tabe Chat. Rovnaký princíp: žiadny vlastný výpočet "čo je nové", len
// zloženie z existujúcich zdrojov pravdy (neprečítané správy, zverejnené plány/
// jedálničky, blížiace sa termíny). Zámerne bez importu Supabase/servera — čisté
// funkcie, dáta zbiera lib/portal/attentionData.ts.
//
// Skrývanie (migrácia 0056, client_notification_dismissals) — kľúč nesie
// IDENTITU situácie, takže skrytie nikdy nezatieni novú situáciu:
//  - nový tréningový plán: `plan:<planId>`,
//  - nový jedálniček: `meal:<planId>`,
//  - blížiaci sa termín: `appt:<appointmentId>`.
// Neprečítané správy sa neskrývajú — "prečítať" znamená skutočné read_at
// (mark_messages_read), rovnako ako na strane trénera.

import { bellTranslator, formatApptWhen } from "@/lib/i18n/bell";
import { formatKcal } from "@/lib/dashboard/attention";
import type { Locale } from "@/lib/i18n/locales";

export const planDismissKey = (planId: string) => `plan:${planId}`;
export const mealDismissKey = (planId: string) => `meal:${planId}`;
export const apptDismissKey = (appointmentId: string) => `appt:${appointmentId}`;
/** Tréner upravil už zverejnený jedálniček (0101 content_updated_at): kľúč nesie čas úpravy → ďalšia úprava vyskočí znova. */
export const mealEditDismissKey = (planId: string, updatedAtIso: string) =>
  `mealup:${planId}-${Math.floor(Date.parse(updatedAtIso) / 1000) || 0}`;
/** Tréner upravil klientov makro cieľ (nutrition_profiles.updated_at): kľúč nesie čas úpravy. */
export const macroDismissKey = (updatedAtIso: string) => `macro:${Math.floor(Date.parse(updatedAtIso) / 1000) || 0}`;
export const highFiveDismissKey = (highFiveId: string) => `hf:${highFiveId}`;
/** Komentár trénera k tréningu (0092): kľúč nesie čas poslednej úpravy, takže upravený komentár vyskočí znova. */
export const commentDismissKey = (logId: string, updatedAtIso: string) =>
  `wc:${logId}-${Math.floor(Date.parse(updatedAtIso) / 1000) || 0}`;

const KEY_PATTERN = /^(plan|meal|mealup|macro|appt|hf|wc):[\w-]{1,80}$/;
/** Server action neprijme ľubovoľný reťazec — len kľúče v tvare, ktorý vyrábajú funkcie vyššie. */
export function isValidClientDismissKey(key: unknown): key is string {
  return typeof key === "string" && key.length <= 120 && KEY_PATTERN.test(key);
}

/** Termín sa stáva "upozornením" (nie len pasívnou kartou na Dnes) od tohto počtu hodín vopred. */
export const APPOINTMENT_REMINDER_HOURS = 24; // deň vopred (rovnako ako u trénera)
/**
 * Plán/jedálniček sa počíta ako "nový" len do tohto počtu dní od vytvorenia —
 * BEZ tohto okna by pri prvom nasadení tejto featury vyskočili ako "nové"
 * VŠETKY historické plány klienta naraz (nájdené pri reálnom teste, zvonček
 * ukázal "9+" a desiatky položiek). Tréningové plány: `created_at` (nemajú published_at);
 * jedálničky: `meal_plans.published_at` (0101), pred migráciou `created_at`.
 */
export const NEW_PLAN_WINDOW_DAYS = 14;
/** Na koľko dní sa skryje pripomienka termínu, kým sa nevráti (termín medzitým neprejde). */
export const DISMISS_APPOINTMENT_DAYS = 2;

export interface AttentionNewPlan {
  id: string;
  name: string;
  key: string;
}

/** Trénerova úprava makro cieľa klienta. */
export interface AttentionMacro {
  caloriesTarget: number;
  key: string;
}

export interface AttentionAppointment {
  id: string;
  title: string;
  startsAt: string;
  key: string;
}

/** High five od trénera (gamifikácia, 0078) — zobrazí sa, kým ho klient neotvorí/neskryje. */
export interface AttentionHighFive {
  id: string;
  key: string;
  /** názov cviku pri rekorde, null pri odznaku */
  exercise: string | null;
}

/** Tréner okomentoval klientov dokončený tréning (0092) — kým ho klient neotvorí (seen_at) alebo neskryje. */
export interface AttentionComment {
  logId: string;
  key: string;
  /** názov dňa tréningu (alebo dátum, keď deň zanikol) */
  dayName: string;
  /** odkaz na tréning (Tréning → deň), prípadne /portal */
  href: string;
}

/** Komentár sa v zvončeku ukazuje len takto dlho od poslednej úpravy. */
export const COMMENT_WINDOW_DAYS = 30;

/** High five sa v zvončeku ukazuje len takto dlho od odoslania. */
export const HIGH_FIVE_WINDOW_DAYS = 14;

export interface PortalAttentionData {
  /** neprečítané správy od trénera ALEBO systémové (AI proaktívny check-in, GDPR notice...) */
  unread: number;
  newPlans: AttentionNewPlan[];
  newMealPlans: AttentionNewPlan[];
  /** už zverejnené jedálničky, ktoré tréner upravil (0101; voliteľné — chýba pred migráciou) */
  editedMealPlans?: AttentionNewPlan[];
  /** tréner upravil makro cieľ (voliteľné) */
  macro?: AttentionMacro | null;
  /** termín(y) do APPOINTMENT_REMINDER_HOURS hodín, najbližší prvý */
  appointments: AttentionAppointment[];
  /** high five od trénera za rekord/odznak (voliteľné — chýba pred migráciou 0078) */
  highFives?: AttentionHighFive[];
  /** komentáre trénera k tréningom (voliteľné — chýba pred migráciou 0092) */
  comments?: AttentionComment[];
}

/** Odstráni skryté upozornenia — vstup pre odznak aj zoznam zvončeka. */
export function applyPortalDismissals(
  data: PortalAttentionData,
  dismissed: ReadonlySet<string>,
): PortalAttentionData {
  return {
    unread: data.unread,
    newPlans: data.newPlans.filter((p) => !dismissed.has(p.key)),
    newMealPlans: data.newMealPlans.filter((p) => !dismissed.has(p.key)),
    editedMealPlans: (data.editedMealPlans ?? []).filter((p) => !dismissed.has(p.key)),
    macro: data.macro && !dismissed.has(data.macro.key) ? data.macro : null,
    appointments: data.appointments.filter((a) => !dismissed.has(a.key)),
    highFives: (data.highFives ?? []).filter((h) => !dismissed.has(h.key)),
    comments: (data.comments ?? []).filter((c) => !dismissed.has(c.key)),
  };
}

export interface PortalAttentionLink {
  label: string;
  meta: string;
  href: string;
  dismissKey?: string;
}

export interface PortalAttentionItem {
  id: "messages" | "plans" | "meals" | "mealEdits" | "macro" | "appointments" | "highFives" | "comments";
  tone: "alert" | "watch";
  title: string;
  /** null = nadpis nie je odkaz (klikateľné sú len podpoložky) */
  href: string | null;
  links: PortalAttentionLink[];
  /** "Označiť ako prečítané" (len správy) — nastaví skutočné read_at */
  markRead: boolean;
  dismiss: { keys: string[]; days: number | null } | null;
  /** klik na nadpis (odkaz) upozornenie zároveň skryje — nový plán/jedálniček je „videný“ */
  dismissOnOpen?: boolean;
}

/** Odkaz na konkrétny plán v sekcii Tréning — rozbalí ho a posunie sa naň (TrainingSection). */
export const portalPlanHref = (planId: string) => `/portal/trening?plan=${encodeURIComponent(planId)}`;

/** Odkaz na konkrétny jedálniček v Strave — zobrazí ho (aktívny jedálniček sa nemení), ako ?plan= v Tréningu. */
export const portalMealPlanHref = (planId: string) => `/portal/strava?plan=${encodeURIComponent(planId)}`;

/** Počet na odznaku zvončeka: neprečítané správy + nové plány/jedálničky + blížiace sa termíny. */
export function portalAttentionTotal(data: PortalAttentionData): number {
  return data.unread + data.newPlans.length + data.newMealPlans.length + (data.editedMealPlans?.length ?? 0) + (data.macro ? 1 : 0) + data.appointments.length + (data.highFives?.length ?? 0) + (data.comments?.length ?? 0);
}

/**
 * Položky zvončeka v poradí naliehavosti: čakajúce správy, blížiace sa termíny
 * (časovo najkritickejšie), nové plány, nové jedálničky. Očakáva už odfiltrované
 * skryté upozornenia (applyPortalDismissals).
 */
export function buildPortalAttentionItems(data: PortalAttentionData, locale: Locale = "sk"): PortalAttentionItem[] {
  const items: PortalAttentionItem[] = [];
  const t = bellTranslator(locale);

  if (data.unread > 0) {
    items.push({
      id: "messages",
      tone: "alert",
      title: t("client.unreadFromTrainer", { count: data.unread }),
      href: "/portal/chat",
      links: [],
      markRead: true,
      dismiss: null,
    });
  }

  if (data.appointments.length > 0) {
    items.push({
      id: "appointments",
      tone: "alert",
      title: t("upcoming", { count: data.appointments.length }),
      href: null,
      links: data.appointments.map((a) => ({
        label: a.title,
        meta: formatApptWhen(a.startsAt, locale),
        href: "/portal",
        dismissKey: a.key,
      })),
      markRead: false,
      dismiss: { keys: data.appointments.map((a) => a.key), days: DISMISS_APPOINTMENT_DAYS },
    });
  }

  const commented = data.comments ?? [];
  if (commented.length > 0) {
    items.push({
      id: "comments",
      tone: "alert",
      title:
        commented.length === 1
          ? t("client.workoutCommented", { day: commented[0].dayName })
          : t("client.workoutsCommented", { count: commented.length }),
      href: commented.length === 1 ? commented[0].href : null,
      links:
        commented.length === 1
          ? []
          : commented.map((c) => ({ label: c.dayName, meta: "", href: c.href, dismissKey: c.key })),
      markRead: false,
      dismiss: { keys: commented.map((c) => c.key), days: null },
      dismissOnOpen: true,
    });
  }

  const fives = data.highFives ?? [];
  if (fives.length > 0) {
    items.push({
      id: "highFives",
      tone: "watch",
      title:
        fives.length > 1
          ? t("client.highFives", { count: fives.length })
          : fives[0].exercise
            ? t("client.highFivePr", { exercise: fives[0].exercise })
            : t("client.highFiveBadge"),
      href: "/portal/uspechy",
      links: [],
      markRead: false,
      dismiss: { keys: fives.map((h) => h.key), days: null },
      dismissOnOpen: true,
    });
  }

  if (data.newPlans.length > 0) {
    items.push({
      id: "plans",
      tone: "watch",
      title:
        data.newPlans.length === 1
          ? t("client.newPlan", { name: data.newPlans[0].name })
          : t("client.newPlans", { count: data.newPlans.length }),
      href: data.newPlans.length === 1 ? portalPlanHref(data.newPlans[0].id) : null,
      links:
        data.newPlans.length === 1
          ? []
          : data.newPlans.map((p) => ({ label: p.name, meta: "", href: portalPlanHref(p.id), dismissKey: p.key })),
      markRead: false,
      dismiss: { keys: data.newPlans.map((p) => p.key), days: null },
      dismissOnOpen: true,
    });
  }

  if (data.newMealPlans.length > 0) {
    items.push({
      id: "meals",
      tone: "watch",
      title:
        data.newMealPlans.length === 1
          ? t("client.newMealPlan", { name: data.newMealPlans[0].name })
          : t("client.newMealPlans", { count: data.newMealPlans.length }),
      href: data.newMealPlans.length === 1 ? portalMealPlanHref(data.newMealPlans[0].id) : null,
      links:
        data.newMealPlans.length === 1
          ? []
          : data.newMealPlans.map((p) => ({ label: p.name, meta: "", href: portalMealPlanHref(p.id), dismissKey: p.key })),
      markRead: false,
      dismiss: { keys: data.newMealPlans.map((p) => p.key), days: null },
      dismissOnOpen: true,
    });
  }

  const edited = data.editedMealPlans ?? [];
  if (edited.length > 0) {
    items.push({
      id: "mealEdits",
      tone: "watch",
      title: edited.length === 1 ? t("client.mealPlanEdited", { name: edited[0].name }) : t("client.mealPlansEdited", { count: edited.length }),
      href: edited.length === 1 ? portalMealPlanHref(edited[0].id) : null,
      links: edited.length === 1 ? [] : edited.map((p) => ({ label: p.name, meta: "", href: portalMealPlanHref(p.id), dismissKey: p.key })),
      markRead: false,
      dismiss: { keys: edited.map((p) => p.key), days: null },
      dismissOnOpen: true,
    });
  }

  if (data.macro) {
    items.push({
      id: "macro",
      tone: "watch",
      title: t("client.macroChanged", { kcal: formatKcal(data.macro.caloriesTarget, locale) }),
      href: "/portal/strava",
      links: [],
      markRead: false,
      dismiss: { keys: [data.macro.key], days: null },
      dismissOnOpen: true,
    });
  }

  return items;
}
