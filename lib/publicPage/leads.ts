// FitPilot — záujemcovia (leady) z verejnej stránky trénera: validácia a čistenie formulára, stavy,
// rozhodnutie o limitoch odosielania. Čistý modul bez I/O (testy: e2e/public-page.spec.ts).
// Limity zrkadlí SQL reserve_lead_submit() z migrácií 0083 a 0104 — pri zmene pravidiel upraviť OBE miesta.

import { charLength, cleanLine, cleanMultiline } from "@/lib/branding/validation";
import { normalizeEmail } from "@/lib/mail/sanitize";

export const LEAD_GOALS = ["weight_loss", "muscle_gain", "fitness", "health", "other"] as const;
export type LeadGoal = (typeof LEAD_GOALS)[number];
export const LEAD_EXPERIENCE = ["beginner", "intermediate", "advanced"] as const;
export type LeadExperience = (typeof LEAD_EXPERIENCE)[number];

export const LEAD_LIMITS_TEXT = {
  nameMin: 2,
  nameMax: 80,
  phoneMax: 25,
  availabilityMax: 120,
  messageMax: 1000,
  /** spojený text (pôvodná správa + doplnenia) — CHECK v 0104 */
  messageJoinedMax: 4000,
  notesMax: 2000,
  /** najviac odkazov v správe (spam) */
  maxLinks: 2,
} as const;

export type LeadErrorCode =
  | "nameInvalid"
  | "emailInvalid"
  | "phoneInvalid"
  | "goalInvalid"
  | "experienceInvalid"
  | "availabilityTooLong"
  | "messageTooLong"
  | "tooManyLinks"
  | "consentRequired";

export interface LeadInput {
  name: string;
  email: string;
  phone: string | null;
  goal: LeadGoal;
  experience: LeadExperience;
  availability: string;
  message: string;
}

export type LeadValidation = { ok: true; value: LeadInput } | { ok: false; code: LeadErrorCode };

const inList = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);

/** Telefón: čísla, medzery, +, -, zátvorky; 7–15 číslic (E.164). Prázdny = bez telefónu. */
export function cleanPhone(input: unknown): { ok: true; value: string | null } | { ok: false } {
  if (typeof input !== "string" || input.trim() === "") return { ok: true, value: null };
  const v = input.normalize("NFC").trim();
  if (v.length > LEAD_LIMITS_TEXT.phoneMax || !/^\+?[0-9 ()./-]+$/.test(v)) return { ok: false };
  const digits = v.replace(/\D/g, "").length;
  if (digits < 7 || digits > 15) return { ok: false };
  return { ok: true, value: v.replace(/\s{2,}/g, " ") };
}

/** Počet odkazov v texte (http(s)://, www.) — spamové správy ich nesú viac. */
export function countLinks(text: string): number {
  return (text.match(/\b(?:https?:\/\/|www\.)\S+/gi) ?? []).length;
}

export function validateLead(raw: {
  name: unknown;
  email: unknown;
  phone: unknown;
  goal: unknown;
  experience: unknown;
  availability: unknown;
  message: unknown;
  consent: unknown;
}): LeadValidation {
  const name = cleanLine(raw.name);
  if (charLength(name) < LEAD_LIMITS_TEXT.nameMin || charLength(name) > LEAD_LIMITS_TEXT.nameMax) return { ok: false, code: "nameInvalid" };
  const email = normalizeEmail(raw.email);
  if (!email) return { ok: false, code: "emailInvalid" };
  const phone = cleanPhone(raw.phone);
  if (!phone.ok) return { ok: false, code: "phoneInvalid" };
  if (!inList(LEAD_GOALS, raw.goal)) return { ok: false, code: "goalInvalid" };
  if (!inList(LEAD_EXPERIENCE, raw.experience)) return { ok: false, code: "experienceInvalid" };
  const availability = cleanLine(raw.availability);
  if (charLength(availability) > LEAD_LIMITS_TEXT.availabilityMax) return { ok: false, code: "availabilityTooLong" };
  const message = cleanMultiline(raw.message);
  if (charLength(message) > LEAD_LIMITS_TEXT.messageMax) return { ok: false, code: "messageTooLong" };
  if (countLinks(message) + countLinks(availability) + countLinks(name) > LEAD_LIMITS_TEXT.maxLinks) return { ok: false, code: "tooManyLinks" };
  if (!(raw.consent === true || raw.consent === "1" || raw.consent === "on" || raw.consent === "true")) return { ok: false, code: "consentRequired" };
  return { ok: true, value: { name, email, phone: phone.value, goal: raw.goal, experience: raw.experience, availability, message } };
}

// ------------------------------------------------------------------ vybraná služba

/** Najviac znakov názvu služby pri záujemcovi (= limit názvu služby, CHECK v 0091). */
export const LEAD_SERVICE_MAX = 60;

/**
 * Služba, ktorú záujemca vybral vo formulári (voliteľné pole `service`). Uloží sa len presný názov jednej zo
 * služieb trénera (kópia textu — id služieb nie sú stále, ukladajú sa podľa pozície); čokoľvek iné (prázdne,
 * „Ešte neviem“, podvrhnutý text, príliš dlhý) = "" (bez služby). Lead sa kvôli službe nikdy neodmietne.
 */
export function resolveLeadService(raw: unknown, names: readonly string[]): string {
  const picked = cleanLine(raw);
  if (!picked || charLength(picked) > LEAD_SERVICE_MAX) return "";
  return names.some((n) => cleanLine(n) === picked) ? picked : "";
}

// ------------------------------------------------------------------ stavy záujemcu

export const LEAD_STATUSES = ["new", "contacted", "invited", "client", "closed"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const isLeadStatus = (v: unknown): v is LeadStatus => inList(LEAD_STATUSES, v);

/**
 * Povolené zmeny stavu rukou trénera. Tréner môže stav posunúť ľubovoľne medzi „nový“, „kontaktovaný“
 * a „uzavretý“ (aj späť — omyl sa dá opraviť); stav „pozvaný“ nastavuje len odoslanie pozvánky a stav „klient“
 * len spárovanie záujemcu (claim_lead_invite) — nie ručne, aby zodpovedali tomu, čo sa naozaj stalo.
 * Záujemcu, ktorý už je klient, sa stav nemení (klient je koncový stav).
 */
export function canSetStatus(from: LeadStatus, to: LeadStatus): boolean {
  if (from === to) return false;
  if (to === "invited" || to === "client") return false;
  if (from === "client") return false;
  return true;
}

/** Po odoslaní pozvánky: nový/kontaktovaný → pozvaný; už pozvaný ostáva; uzavretý sa neotvára znova; klient ostáva klientom. */
export function statusAfterInvite(from: LeadStatus): LeadStatus {
  return from === "closed" || from === "client" ? from : "invited";
}

/** Po doplnení správy záujemcom: uzavretý a klient ostávajú; ostatné sa vrátia na „nový“ (tréner má vidieť novú správu). */
export function statusAfterFollowup(from: LeadStatus): LeadStatus {
  return from === "closed" || from === "client" ? from : "new";
}

/** Pozvánku možno poslať len kým záujemca nie je klient. */
export const canInviteLead = (status: LeadStatus): boolean => status !== "client";

/** „Pridať ako klienta“ len pri stavoch pred konverziou a ak záujemca ešte nemá klienta. */
export const canAddLeadAsClient = (status: LeadStatus, clientId: string | null | undefined): boolean =>
  !clientId && (status === "new" || status === "contacted" || status === "invited");

// ------------------------------------------------------------------ pozvánka záujemcu (token)

/** Platnosť pozvánky záujemcu v dňoch. */
export const LEAD_INVITE_DAYS = 30;
/** Tvar tokenu (32 náhodných bajtov v base64url = 43 znakov): isLeadToken v lib/invite/pending.ts. */

// ------------------------------------------------------------------ doplnenie správy

/** Oddeľovač doplnenia: „— Doplnenie 19. 12. 14:05 —“ (čas v Europe/Bratislava). */
export function followupSeparator(at: Date, label = "Doplnenie"): string {
  const parts = new Intl.DateTimeFormat("sk-SK", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Bratislava" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `— ${label} ${get("day")}. ${get("month")}. ${get("hour")}:${get("minute")} —`;
}

/**
 * Spojí pôvodnú správu a doplnenie: `<pôvodná>\n\n— Doplnenie 19. 12. 14:05 —\n<nová>`. Prázdne doplnenie nič nepridá
 * (vráti pôvodný text). Výsledok sa orezá na `messageJoinedMax` (CHECK 0104) — doplnenie sa skráti, pôvodný text ostáva.
 */
export function appendFollowup(original: string, addition: string, at: Date, label = "Doplnenie"): string {
  const add = addition.trim();
  if (!add) return original;
  const head = original.trim();
  const block = `${followupSeparator(at, label)}\n${add}`;
  const joined = head ? `${head}\n\n${block}` : block;
  return charLength(joined) <= LEAD_LIMITS_TEXT.messageJoinedMax ? joined : Array.from(joined).slice(0, LEAD_LIMITS_TEXT.messageJoinedMax).join("");
}

// ------------------------------------------------------------------ súhlas

/**
 * Verzia znenia súhlasu so spracovaním údajov záujemcu (messages/{sk,cs}/publicPage.json → lead.consent).
 * Pri ZMENE textu súhlasu treba túto verziu zvýšiť (nový dátum) — ukladá sa pri každom záujemcovi ako dôkaz,
 * s akým znením súhlasil.
 */
export const LEAD_CONSENT_VERSION = "lead-consent-2026-12-19";

// ------------------------------------------------------------------ limity odosielania

export const LEAD_SUBMIT_LIMITS = {
  /** z jednej IP (hash) */
  perIpHour: 5,
  perIpDay: 15,
  /** na jedného trénera — MÄKKÝ limit: nad ním sa záujemca uloží, ale trénerovi sa nepošle e-mail (zvonček ho ukáže) */
  perTrainerHourQuiet: 10,
  perTrainerDayQuiet: 40,
  /** na jedného trénera — TVRDÝ strop (poistka proti záplave): až nad ním sa formulár odmietne */
  perTrainerHour: 60,
  perTrainerDay: 200,
  /** tá istá adresa trénerovi: do tolkých hodín sa ďalšia správa pripojí k pôvodnému záujemcovi (doplnenie) */
  emailCooldownHours: 24,
  /** najviac doplnení na záujemcu v okne cooldownu, potom „duplicate“ */
  maxFollowups: 3,
} as const;

export interface LeadSubmitCounts {
  ipHour: number;
  ipDay: number;
  trainerHour: number;
  trainerDay: number;
  /** pokusy s rovnakou e-mailovou adresou tomu istému trénerovi v cooldown okne (pôvodné odoslanie + doplnenia) */
  emailInWindow: number;
  /** existuje pôvodný záujemca z okna (zmazaný = duplicate); predvolene áno */
  emailLeadExists?: boolean;
}

export type LeadSubmitDecision = "ok" | "ok_quiet" | "followup" | "followup_quiet" | "duplicate" | "ip_hour" | "ip_day" | "trainer_hour" | "trainer_day";

/**
 * Poradie kontrol je rovnaké ako v SQL: duplicita/doplnenie → IP hodina → IP deň → tréner hodina (tvrdý strop) →
 * tréner deň (tvrdý strop); mäkký limit len umlčí e-mail (`*_quiet`).
 */
export function decideLeadSubmit(counts: LeadSubmitCounts, limits = LEAD_SUBMIT_LIMITS): LeadSubmitDecision {
  const followup = counts.emailInWindow > 0;
  if (followup && (counts.emailLeadExists === false || counts.emailInWindow - 1 >= limits.maxFollowups)) return "duplicate";
  if (counts.ipHour >= limits.perIpHour) return "ip_hour";
  if (counts.ipDay >= limits.perIpDay) return "ip_day";
  if (counts.trainerHour >= limits.perTrainerHour) return "trainer_hour";
  if (counts.trainerDay >= limits.perTrainerDay) return "trainer_day";
  const quiet = counts.trainerHour >= limits.perTrainerHourQuiet || counts.trainerDay >= limits.perTrainerDayQuiet;
  if (followup) return quiet ? "followup_quiet" : "followup";
  return quiet ? "ok_quiet" : "ok";
}

/** Bez e-mailu trénerovi (mäkký limit prekročený). */
export const isQuietDecision = (d: LeadSubmitDecision): boolean => d === "ok_quiet" || d === "followup_quiet";
export const isFollowupDecision = (d: LeadSubmitDecision): boolean => d === "followup" || d === "followup_quiet";

/** Záujemcovia sa po tomto čase automaticky mažú (GDPR, purge_old_leads v 0083). */
export const LEAD_RETENTION_MONTHS = 12;

/** Dní do automatického zmazania záujemcu (zaokrúhlené nahor; záporné = už po lehote). */
export function leadDeleteDate(createdAt: Date, months = LEAD_RETENTION_MONTHS): Date {
  const d = new Date(createdAt.getTime());
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}
export function daysUntilLeadDeletion(createdAt: Date, now: Date = new Date(), months = LEAD_RETENTION_MONTHS): number {
  return Math.ceil((leadDeleteDate(createdAt, months).getTime() - now.getTime()) / 86_400_000);
}
/** Zoznam ukáže štítok „Zmaže sa o N dní“, keď zostáva najviac toľko dní. */
export const LEAD_DELETE_WARN_DAYS = 30;

/** Odkaz z e-mailu trénerovi: detail záujemcu, ak je známe id (UUID), inak zoznam. */
export function leadMailLink(site: string, leadId?: string | null): string {
  return leadId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(leadId) ? `${site}/dashboard/zaujemcovia/${leadId}` : `${site}/dashboard/zaujemcovia`;
}
