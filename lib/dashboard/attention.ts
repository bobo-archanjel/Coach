// FitPilot — jednotné centrum upozornení pre trénera (zvonček, feature/funkcionalita).
// Zámerne bez importu Supabase/servera: typy + čisté funkcie, aby ich vedela
// použiť klientská komponenta aj unit test (e2e/attention.spec.ts). Dáta zbiera
// server action app/dashboard/attention/actions.ts z EXISTUJÚCICH zdrojov pravdy
// (lateStatus.ts, healthDigest.ts, počet neprečítaných správ) — zvonček nemá vlastnú
// definíciu "meškania" ani digestu, len ich zloží do jedného zoznamu.
//
// Skrývanie upozornení (migrácia 0035, tabuľka notification_dismissals) — nech
// upozornenie "nesvieti" donekonečna. Kľúč skrytia nesie IDENTITU situácie, takže
// skrytie nikdy nezaťaží novú situáciu:
//  - meškajúci klient: `late:<clientId>:<since>` na 7 dní (potom sa vráti, ak stále
//    mešká; po novom tréningu sa `since` zmení = nové meškanie svieti znova),
//  - týždenný digest: `digest:<weekStart>` (budúci týždeň príde nový),
//  - checklist prvých krokov: `onboarding`.
// Neprečítané správy sa neskrývajú — "prečítať" znamená skutočné read_at
// (mark_messages_read), inak by sa odznaky rozišli s realitou.

import type { HealthBucket } from "./healthDigest";
import { bellTranslator, formatApptWhen, formatBellDate } from "@/lib/i18n/bell";
import type { Locale } from "@/lib/i18n/locales";

/** Na koľko dní sa skryje meškajúci klient, kým sa upozornenie nevráti. */
export const DISMISS_LATE_DAYS = 7;
export const ONBOARDING_DISMISS_KEY = "onboarding";

export const lateDismissKey = (clientId: string, since: string) => `late:${clientId}:${since}`;
/** Klient nezapisuje stravu (≥ 5 dní): `since` = dátum posledného zápisu / pridelenia — nový zápis posunie kľúč, nové meškanie svieti znova. */
export const noFoodLogDismissKey = (clientId: string, since: string) => `nolog:${clientId}:${since}`;
/** Klient si nastavil / upravil vlastné makrá: kľúč nesie čas poslednej úpravy, takže nová úprava vyskočí znova. */
export const ownMacrosDismissKey = (clientId: string, updatedAtIso: string) =>
  `cmacro:${clientId}-${Math.floor(Date.parse(updatedAtIso) / 1000) || 0}`;
/** Vlastné makrá klienta sa vo zvončeku ukazujú len takto dlho od poslednej úpravy. */
export const OWN_MACROS_WINDOW_DAYS = 14;
/** Odkaz do výživy v detaile klienta (záložka Jedálničky). */
export const clientNutritionHref = (clientId: string) => `/dashboard/klienti/${clientId}?sekcia=jedalnicky`;
/** AI upozornila trénera na bolesť / krízu klienta (lib/dashboard/safetyAlerts.ts): kľúč = id správy. */
export const safetyDismissKey = (messageId: string) => `alert:${messageId}`;
/** Nevidené upozornenie AI sa ukazuje takto dlho. */
export const SAFETY_WINDOW_DAYS = 30;
/** Nový klient (spárovanie kódom / pozvánkou): kľúč nesie čas spárovania, takže opätovné pridanie po odpojení vyskočí znova. */
export const newClientDismissKey = (clientId: string, pairedAtIso: string) =>
  `newc:${clientId}-${Math.floor(Date.parse(pairedAtIso) / 1000) || 0}`;
/** Nový klient sa vo zvončeku ukazuje len takto dlho od spárovania. */
export const NEW_CLIENT_WINDOW_DAYS = 7;
/** Klient ukončil spoluprácu / požiadal o zmazanie dát (trainer_notifications, 0102): kľúč = id upozornenia. */
export const clientLeftDismissKey = (notificationId: string) => `left:${notificationId}`;
export const deletionRequestDismissKey = (notificationId: string) => `delreq:${notificationId}`;
/** Upozornenia z trainer_notifications sa ukazujú takto dlho. */
export const TRAINER_NOTIFICATION_WINDOW_DAYS = 30;
/** Dĺžka lehoty od žiadosti o zmazanie dát po skutočné zmazanie (rovnako ako /dashboard a portál). */
export const DELETION_GRACE_DAYS = 30;
export const digestDismissKey = (weekStart: string) => `digest:${weekStart}`;
export const apptDismissKey = (appointmentId: string) => `appt:${appointmentId}`;
/** Úspech klienta (rekord / odznak / splnená výzva) bez high five. Staré kľúče `chal:` ostávajú platné (KEY_PATTERN). */
export const achievementDismissKey = (achievementId: string) => `ach:${achievementId}`;
/** Úspechy bez high five sa vo zvončeku ukazujú len takto dlho. */
export const ACHIEVEMENT_WINDOW_DAYS = 7;
/** Udalosť v okne: tréner poslal high five → zvonček hneď obnoví dáta (úspech z neho zmizne). */
export const HIGH_FIVE_SENT_EVENT = "fitpilot:high-five-sent";

/** Termín sa ukáže vo zvončeku trénera (aj klienta) deň vopred — od tohto počtu hodín pred začiatkom. */
export const APPOINTMENT_REMINDER_HOURS = 24;

const KEY_PATTERN = /^(late:[\w-]{1,64}:\d{4}-\d{2}-\d{2}|digest:\d{4}-\d{2}-\d{2}|nolog:[\w-]{1,64}:\d{4}-\d{2}-\d{2}|cmacro:[\w-]{1,80}|appt:[\w-]{1,64}|alert:[\w-]{1,64}|chal:[\w-]{1,64}|ach:[\w-]{1,64}|newc:[\w-]{1,80}|left:[\w-]{1,64}|delreq:[\w-]{1,64}|onboarding)$/;
/** Server action neprijme ľubovoľný reťazec — len kľúče v tvare, ktorý vyrábajú funkcie vyššie. */
export function isValidDismissKey(key: unknown): key is string {
  return typeof key === "string" && key.length <= 120 && KEY_PATTERN.test(key);
}

export interface AttentionLateClient {
  id: string;
  name: string;
  days: number;
  /** kľúč skrytia (lateDismissKey) */
  key: string;
}

/** Klient s neprečítanými správami (meno namiesto „od klientov“ vo zvončeku). */
export interface AttentionUnreadClient {
  id: string;
  name: string;
  count: number;
}

/** Termín trénera do APPOINTMENT_REMINDER_HOURS hodín. */
export interface AttentionAppointment {
  id: string;
  /** null = vlastná udalosť trénera bez klienta */
  clientName: string | null;
  title: string;
  startsAt: string;
  /** kľúč skrytia (apptDismissKey) */
  key: string;
}

/** Úspech klienta (rekord / odznak / výzva), za ktorý tréner ešte nedal high five. */
export interface AttentionAchievement {
  id: string;
  clientId: string;
  clientName: string;
  /** hotový krátky text („Nový rekord: …“) */
  text: string;
  /** kľúč skrytia (achievementDismissKey) */
  key: string;
}

/** Klient si nastavil / upravil vlastné makrá (client_macro_goals, 0089). */
export interface AttentionOwnMacros {
  id: string;
  name: string;
  caloriesTarget: number;
  /** kľúč skrytia (ownMacrosDismissKey) */
  key: string;
}

/** Upozornenie AI na bolesť / zranenie / krízu klienta. */
export interface AttentionSafety {
  id: string;
  clientId: string;
  name: string;
  crisis: boolean;
  /** kľúč skrytia (safetyDismissKey) */
  key: string;
}

/** Nový klient spárovaný v posledných dňoch (clients.paired_at). */
export interface AttentionNewClient {
  id: string;
  name: string;
  pairedAt: string;
  /** kľúč skrytia (newClientDismissKey) */
  key: string;
}

/** Klient, ktorý sa odpojil (trainer_notifications.kind = client_left). */
export interface AttentionClientLeft {
  /** id upozornenia */
  id: string;
  name: string;
  at: string;
  /** kľúč skrytia (clientLeftDismissKey) */
  key: string;
}

/** Klient požiadal o zmazanie dát a zmazanie ešte čaká (kind = client_deletion_requested). */
export interface AttentionDeletionRequest {
  /** id upozornenia */
  id: string;
  clientId: string;
  name: string;
  /** kedy sa dáta zmažú (ISO) */
  purgeAt: string;
  /** kľúč skrytia (deletionRequestDismissKey) */
  key: string;
}

export interface AttentionData {
  /** noví klienti (spárovaní za posledných 7 dní, majú účet) (voliteľné) */
  newClients?: AttentionNewClient[];
  /** klienti, ktorí sa odpojili (voliteľné — chýba pred migráciou 0102) */
  left?: AttentionClientLeft[];
  /** žiadosti klientov o zmazanie dát (voliteľné — chýba pred migráciou 0102) */
  deletionRequests?: AttentionDeletionRequest[];
  /** nevidené upozornenia AI na bolesť / krízu klienta (voliteľné) */
  safety?: AttentionSafety[];
  /** klienti s trénerovým jedálničkom/makrami, ktorí ≥ 5 dní nezapisujú stravu (voliteľné) */
  noFoodLog?: AttentionLateClient[];
  /** klienti, ktorí si nastavili vlastné makrá (voliteľné — chýba pred migráciou 0089) */
  ownMacros?: AttentionOwnMacros[];
  /** noví záujemcovia z verejnej stránky (voliteľné — chýba pred migráciou 0083 / bez Business) */
  newLeads?: number;
  /** úspechy klientov bez high five (voliteľné — chýba pred migráciou 0078) */
  achievements?: AttentionAchievement[];
  /** neprečítané správy od klientov */
  unread: number;
  /** rozpis neprečítaných správ po klientoch (najviac správ prvý); bez neho všeobecný text */
  unreadByClient?: AttentionUnreadClient[];
  /** blížiace sa termíny (do APPOINTMENT_REMINDER_HOURS hodín), najbližší prvý */
  appointments?: AttentionAppointment[];
  /** meškajúci klienti (aktívni, ≥ LATE_THRESHOLD_DAYS bez tréningu), najdlhšie meškajúci prvý */
  late: AttentionLateClient[];
  /** týždenné zhoršenie portfolio-health (najväčšia skupina), null = nič / ešte málo snapshotov */
  digest: { from: HealthBucket; to: HealthBucket; count: number; key: string } | null;
}

/** Odstráni skryté upozornenia — vstup pre odznak aj zoznam zvončeka. */
export function applyDismissals(data: AttentionData, dismissed: ReadonlySet<string>): AttentionData {
  return {
    safety: data.safety?.filter((s) => !dismissed.has(s.key)),
    unread: data.unread,
    newLeads: data.newLeads,
    unreadByClient: data.unreadByClient,
    appointments: data.appointments?.filter((a) => !dismissed.has(a.key)),
    achievements: data.achievements?.filter((c) => !dismissed.has(c.key)),
    late: data.late.filter((c) => !dismissed.has(c.key)),
    noFoodLog: data.noFoodLog?.filter((c) => !dismissed.has(c.key)),
    ownMacros: data.ownMacros?.filter((c) => !dismissed.has(c.key)),
    newClients: data.newClients?.filter((c) => !dismissed.has(c.key)),
    left: data.left?.filter((c) => !dismissed.has(c.key)),
    deletionRequests: data.deletionRequests?.filter((c) => !dismissed.has(c.key)),
    digest: data.digest && !dismissed.has(data.digest.key) ? data.digest : null,
  };
}

export interface AttentionLink {
  label: string;
  meta: string;
  href: string;
  /** kľúč skrytia tejto konkrétnej podpoložky (skryť jedného klienta) */
  dismissKey?: string;
  /** otvorenie odkazu upozornenie neskryje (úspech zmizne až po high five, × ho skryje ručne) */
  keepOnOpen?: boolean;
}

export interface AttentionItem {
  id: "safety" | "messages" | "appointments" | "late" | "noFoodLog" | "ownMacros" | "digest" | "achievements" | "leads" | "deletionRequests" | "left" | "newClients";
  tone: "alert" | "watch";
  title: string;
  /** null = nadpis nie je odkaz (klikateľné sú len podpoložky, napr. konkrétni meškajúci klienti) */
  href: string | null;
  /** podpoložky (napr. konkrétni meškajúci klienti), max MAX_LINKS */
  links: AttentionLink[];
  /** "Označiť ako prečítané" (len správy) — nastaví skutočné read_at */
  markRead: boolean;
  /** skrytie celej položky; `days` null = kým sa nezmení situácia (kľúč to rieši sám) */
  dismiss: { keys: string[]; days: number | null } | null;
}

/** Predvolený názov termínu v DB (kalendar/actions.ts, keď tréner názov nezadá) — nie text UI. */
const DEFAULT_APPT_TITLE = "Termín"; // i18n-ignore

/** „2 400“ — medzery po tisícoch podľa jazyka (nezalomiteľná medzera ako v Intl). */
export function formatKcal(kcal: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "cs" ? "cs-CZ" : "sk-SK", { maximumFractionDigits: 0 }).format(kcal);
}

/** Koľko konkrétnych klientov sa vypíše pod položkou "meškajú"; zvyšok je "a ďalší N". */
const MAX_LINKS = 4;

/** Počet na odznaku zvončeka: neprečítané správy + blížiace sa termíny + meškajúci klienti + klienti so zhoršením. */
export function attentionTotal(data: AttentionData): number {
  return data.unread + (data.safety?.length ?? 0) + (data.appointments?.length ?? 0) + data.late.length + (data.noFoodLog?.length ?? 0) + (data.ownMacros?.length ?? 0) + (data.digest?.count ?? 0) + (data.achievements?.length ?? 0) + (data.newLeads ?? 0) + (data.newClients?.length ?? 0) + (data.left?.length ?? 0) + (data.deletionRequests?.length ?? 0);
}

/** Odznaky „Správy“ v menu a pri klientoch: neprečítané správy + nevidené upozornenia AI. */
export function threadBadges(data: AttentionData): { total: number; byClient: { id: string; count: number }[] | null } {
  const safety = data.safety ?? [];
  const counts = new Map<string, number>();
  // po „Označiť ako prečítané“ je unread 0, ale rozpis po klientoch môže byť ešte starý
  if (data.unread > 0) for (const c of data.unreadByClient ?? []) counts.set(c.id, c.count);
  for (const s of safety) counts.set(s.clientId, (counts.get(s.clientId) ?? 0) + 1);
  return {
    total: data.unread + safety.length,
    byClient: data.unread > 0 && !data.unreadByClient ? null : [...counts].map(([id, count]) => ({ id, count })),
  };
}

/**
 * Položky zvončeka v poradí naliehavosti: upozornenia AI na zdravie/krízu klienta, čakajúce správy (niekto čaká na
 * odpoveď a vybaví sa to za minútu), meškajúci klienti, týždenný digest.
 * Očakáva už odfiltrované skryté upozornenia (applyDismissals).
 */
export function buildAttentionItems(data: AttentionData, locale: Locale = "sk"): AttentionItem[] {
  const items: AttentionItem[] = [];
  const t = bellTranslator(locale);
  const threadHref = (clientId: string) => `/dashboard/spravy?client=${encodeURIComponent(clientId)}`;

  // bolesť / zranenie / kríza klienta — vždy prvé, kríza navrchu a bez orezania na MAX_LINKS
  const safety = [...(data.safety ?? [])].sort((a, b) => Number(b.crisis) - Number(a.crisis));
  if (safety.length > 0) {
    items.push({
      id: "safety",
      tone: "alert",
      title: t("trainer.safety", { count: safety.length }),
      href: null,
      links: safety.map((s) => ({
        label: s.name,
        meta: s.crisis ? t("trainer.safetyCrisis") : t("trainer.safetyHealth"),
        href: threadHref(s.clientId),
        dismissKey: s.key,
        // „videné“ zapíše až otvorené vlákno (markTrainerChatSeenAction), nie samotný klik
        keepOnOpen: true,
      })),
      markRead: false,
      dismiss: { keys: safety.map((s) => s.key), days: null },
    });
  }

  if (data.unread > 0) {
    const byClient = data.unreadByClient ?? [];
    if (byClient.length === 1) {
      // jeden klient → jeho meno v nadpise a odkaz rovno do jeho vlákna
      items.push({
        id: "messages",
        tone: "alert",
        title: t("trainer.unreadFrom", { count: data.unread, name: byClient[0].name }),
        href: threadHref(byClient[0].id),
        links: [],
        markRead: true,
        dismiss: null,
      });
    } else if (byClient.length > 1) {
      const shown = byClient.slice(0, MAX_LINKS);
      const links: AttentionLink[] = shown.map((c) => ({
        label: c.name,
        meta: t("trainer.messageCount", { count: c.count }),
        href: threadHref(c.id),
      }));
      if (byClient.length > shown.length) {
        links.push({ label: t("andMore", { count: byClient.length - shown.length }), meta: "", href: "/dashboard/spravy" });
      }
      items.push({
        id: "messages",
        tone: "alert",
        title: t("unread", { count: data.unread }),
        href: "/dashboard/spravy",
        links,
        markRead: true,
        dismiss: null,
      });
    } else {
      items.push({
        id: "messages",
        tone: "alert",
        title: t("trainer.unreadFromClients", { count: data.unread }),
        href: "/dashboard/spravy",
        links: [],
        markRead: true,
        dismiss: null,
      });
    }
  }

  // noví záujemcovia z verejnej stránky — niekto čaká na odpoveď, hneď za správami
  if ((data.newLeads ?? 0) > 0) {
    items.push({
      id: "leads",
      tone: "alert",
      title: t("trainer.newLeads", { count: data.newLeads ?? 0 }),
      href: "/dashboard/nastavenia?sekcia=zaujemcovia",
      links: [],
      markRead: false,
      dismiss: null,
    });
  }

  const appts = data.appointments ?? [];
  if (appts.length > 0) {
    const shown = appts.slice(0, MAX_LINKS);
    const links: AttentionLink[] = shown.map((a) => {
      // názov len ak ho tréner zadal (bez neho je v DB predvolený „Termín“)
      const title = a.title && a.title !== DEFAULT_APPT_TITLE ? a.title : null;
      const when = formatApptWhen(a.startsAt, locale);
      return {
        // vlastná udalosť (bez klienta): namiesto mena klienta jej názov
        label: a.clientName ?? title ?? t("trainer.ownEvent"),
        meta: a.clientName && title ? `${when} · ${title}` : when,
        href: "/dashboard/kalendar",
        dismissKey: a.key,
      };
    });
    if (appts.length > shown.length) {
      links.push({ label: t("andMore", { count: appts.length - shown.length }), meta: "", href: "/dashboard/kalendar" });
    }
    items.push({
      id: "appointments",
      tone: "alert",
      // rovnaký text ako vo zvončeku klienta (lib/portal/attention.ts)
      title: t("upcoming", { count: appts.length }),
      href: null,
      links,
      markRead: false,
      // termín po čase sám zmizne (prejde), skrytie platí natrvalo
      dismiss: { keys: appts.map((a) => a.key), days: null },
    });
  }

  if (data.late.length > 0) {
    const n = data.late.length;
    const shown = data.late.slice(0, MAX_LINKS);
    const links: AttentionLink[] = shown.map((c) => ({
      label: c.name,
      meta: t("trainer.daysWithout", { count: c.days }),
      href: `/dashboard/klienti/${c.id}`,
      dismissKey: c.key,
    }));
    if (n > shown.length) {
      links.push({ label: t("andMore", { count: n - shown.length }), meta: "", href: "/dashboard" });
    }
    items.push({
      id: "late",
      tone: "alert",
      // zhoda podľa počtu: 1 klient mešká / 2–4 klienti meškajú / 5+ klientov mešká
      title: t("trainer.late", { count: n }),
      href: null,
      links,
      markRead: false,
      dismiss: { keys: data.late.map((c) => c.key), days: DISMISS_LATE_DAYS },
    });
  }

  const noLog = data.noFoodLog ?? [];
  if (noLog.length > 0) {
    const shown = noLog.slice(0, MAX_LINKS);
    const links: AttentionLink[] = shown.map((c) => ({
      label: c.name,
      meta: t("trainer.daysWithoutLog", { count: c.days }),
      href: clientNutritionHref(c.id),
      dismissKey: c.key,
    }));
    if (noLog.length > shown.length) {
      links.push({ label: t("andMore", { count: noLog.length - shown.length }), meta: "", href: "/dashboard" });
    }
    items.push({
      id: "noFoodLog",
      tone: "alert",
      title: t("trainer.noFoodLog", { count: noLog.length }),
      href: null,
      links,
      markRead: false,
      dismiss: { keys: noLog.map((c) => c.key), days: DISMISS_LATE_DAYS },
    });
  }

  // klient požiadal o zmazanie dát — tréner sa o tom dozvie, kým sa dáta nezmažú
  const delReqs = data.deletionRequests ?? [];
  if (delReqs.length > 0) {
    const shown = delReqs.slice(0, MAX_LINKS);
    const links: AttentionLink[] = shown.map((c) => ({
      label: c.name,
      meta: t("trainer.deletionRequestedUntil", { date: formatBellDate(c.purgeAt, locale, true) }),
      href: `/dashboard/klienti/${c.clientId}`,
      dismissKey: c.key,
    }));
    if (delReqs.length > shown.length) {
      links.push({ label: t("andMore", { count: delReqs.length - shown.length }), meta: "", href: "/dashboard" });
    }
    items.push({
      id: "deletionRequests",
      tone: "alert",
      title: t("trainer.deletionRequests", { count: delReqs.length }),
      href: null,
      links,
      markRead: false,
      dismiss: { keys: delReqs.map((c) => c.key), days: null },
    });
  }

  // klient sa odpojil — detail už nie je dostupný, odkaz vedie na zoznam klientov
  const left = data.left ?? [];
  if (left.length > 0) {
    const shown = left.slice(0, MAX_LINKS);
    const links: AttentionLink[] = shown.map((c) => ({
      label: c.name,
      meta: t("trainer.clientLeftMeta", { date: formatBellDate(c.at, locale) }),
      href: "/dashboard",
      dismissKey: c.key,
    }));
    if (left.length > shown.length) {
      links.push({ label: t("andMore", { count: left.length - shown.length }), meta: "", href: "/dashboard" });
    }
    items.push({
      id: "left",
      tone: "watch",
      title: t("trainer.clientLeft", { count: left.length }),
      href: null,
      links,
      markRead: false,
      dismiss: { keys: left.map((c) => c.key), days: null },
    });
  }

  // nový klient — otvorením jeho detailu sa upozornenie skryje (default správanie odkazu)
  const fresh = data.newClients ?? [];
  if (fresh.length > 0) {
    const shown = fresh.slice(0, MAX_LINKS);
    const links: AttentionLink[] = shown.map((c) => ({
      label: c.name,
      meta: t("trainer.newClientMeta", { date: formatBellDate(c.pairedAt, locale) }),
      href: `/dashboard/klienti/${c.id}`,
      dismissKey: c.key,
    }));
    if (fresh.length > shown.length) {
      links.push({ label: t("andMore", { count: fresh.length - shown.length }), meta: "", href: "/dashboard" });
    }
    items.push({
      id: "newClients",
      tone: "watch",
      title: t("trainer.newClients", { count: fresh.length }),
      href: null,
      links,
      markRead: false,
      dismiss: { keys: fresh.map((c) => c.key), days: null },
    });
  }

  const macros = data.ownMacros ?? [];
  if (macros.length > 0) {
    const shown = macros.slice(0, MAX_LINKS);
    const links: AttentionLink[] = shown.map((c) => ({
      label: c.name,
      meta: t("trainer.ownMacrosKcal", { kcal: formatKcal(c.caloriesTarget, locale) }),
      href: clientNutritionHref(c.id),
      dismissKey: c.key,
    }));
    if (macros.length > shown.length) {
      links.push({ label: t("andMore", { count: macros.length - shown.length }), meta: "", href: "/dashboard" });
    }
    items.push({
      id: "ownMacros",
      tone: "watch",
      title: t("trainer.ownMacros", { count: macros.length }),
      href: null,
      links,
      markRead: false,
      dismiss: { keys: macros.map((c) => c.key), days: null },
    });
  }

  const done = data.achievements ?? [];
  if (done.length > 0) {
    const shown = done.slice(0, MAX_LINKS);
    const links: AttentionLink[] = shown.map((c) => ({
      label: c.clientName,
      meta: c.text,
      href: `/dashboard/klienti/${c.clientId}`,
      dismissKey: c.key,
      keepOnOpen: true,
    }));
    if (done.length > shown.length) {
      links.push({ label: t("andMore", { count: done.length - shown.length }), meta: "", href: "/dashboard" });
    }
    items.push({
      id: "achievements",
      tone: "watch",
      title: t("trainer.achievements", { count: done.length }),
      href: null,
      links,
      markRead: false,
      dismiss: { keys: done.map((c) => c.key), days: null },
    });
  }

  if (data.digest) {
    const { from, to, count, key } = data.digest;
    items.push({
      id: "digest",
      tone: "watch",
      title: t("trainer.digest", { count, from: t(`bucket.${from}`), to: t(`bucket.${to}`) }),
      href: "/dashboard/analytika",
      links: [],
      markRead: false,
      dismiss: { keys: [key], days: null },
    });
  }

  return items;
}
