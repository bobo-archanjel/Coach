// FitPilot — AI generátor plánu: partia ku KAŽDÉMU dňu (feature/ai-treningy-partie).
//
// Tréner pri generovaní zvolí počet dní a ku každému dňu partiu (push/pull/legs,
// horná/dolná časť, ...). AI tak presne vie, na čo sa má pri jednotlivých dňoch
// zamerať. Predvyplnený návrh rozdelenia podľa počtu dní dáva `defaultDaySplit`,
// tréner ho môže zmeniť. Appka sama o rozdelení NErozhoduje — len ho dodrží:
// kandidáti pre prompt sa zúžia na zjednotenie partií zo zvolených dní a po
// odpovedi modelu sa cviky každého dňa filtrujú na jeho partiu (planGenerator.ts).
//
// Mapovanie kategória → muscle_group (DAY_CATEGORY_MUSCLE_GROUPS /
// candidatesForCategory) je jediný zdroj pravdy o tom, ktorý cvik patrí do
// ktorej partie.
//
// Čisté funkcie bez závislosti na Supabase/Anthropic SDK — testovateľné
// oddelene (rovnaký vzor ako lib/ai/planTaxonomy.ts).

export type DayCategory =
  | "push"
  | "pull"
  | "legs"
  | "upper"
  | "lower"
  | "fullbody"
  | "arms"
  | "chest"
  | "back"
  | "shoulders";

export const DAY_CATEGORIES: DayCategory[] = [
  "push",
  "pull",
  "legs",
  "upper",
  "lower",
  "fullbody",
  "arms",
  "chest",
  "back",
  "shoulders",
];

/** Slovenský názov kategórie pre prompt modelu (interný). Na zobrazenie a názvy dní/plánov sa používa preklad `labels.dayCategory.<kategória>` (messages/<jazyk>/labels.json). */
// i18n-ignore-start — slovenské nálepky pre prompt modelu (UI: labels.dayCategory)
export const DAY_CATEGORY_LABEL_SK: Record<DayCategory, string> = {
  push: "Tlak (Push)",
  pull: "Ťah (Pull)",
  legs: "Nohy",
  upper: "Horná časť tela",
  lower: "Dolná časť tela",
  fullbody: "Celé telo",
  arms: "Ruky",
  chest: "Hrudník",
  back: "Chrbát",
  shoulders: "Ramená",
};

// i18n-ignore-end
/**
 * muscle_group je v knižnici uložený ako SK reťazec — presne hodnoty z mapy
 * `MUSCLE_SK` v scripts/import-exercises.mjs. Kľúče tu MUSIA sedieť s tou
 * mapou — ak sa import zmení, zmeň aj toto. `krk` (neck) sa zámerne nepriraďuje
 * k žiadnej kategórii dňa (okrajová partia, žiadny deň ju necieli explicitne).
 */
// i18n-ignore-start — slovenské kľúče muscle_group z DB
const CHEST_GROUPS = ["hrudník"];
const BACK_GROUPS = ["chrbát (širák)", "spodný chrbát", "stredný chrbát", "trapézy"];
const SHOULDER_GROUPS = ["ramená"];
const ARM_GROUPS = ["biceps", "triceps", "predlaktia"];
const LEG_GROUPS = [
  "stehná (kvadriceps)",
  "zadné stehná",
  "zadok",
  "lýtka",
  "abduktory (vonkajšie stehná)",
  "adduktory (vnútorné stehná)",
];
/** "core"/brucho nie je vlastná kategória dňa — doplnkovo sa smie objaviť len v legs/lower a fullbody. */
const CORE_GROUPS = ["brucho"];

// i18n-ignore-end
export const DAY_CATEGORY_MUSCLE_GROUPS: Record<DayCategory, string[]> = {
  chest: CHEST_GROUPS,
  back: BACK_GROUPS,
  shoulders: SHOULDER_GROUPS,
  arms: ARM_GROUPS,
  legs: [...LEG_GROUPS, ...CORE_GROUPS],
  lower: [...LEG_GROUPS, ...CORE_GROUPS],
  push: [...CHEST_GROUPS, ...SHOULDER_GROUPS, "triceps"],
  pull: [...BACK_GROUPS, "biceps"],
  upper: [...CHEST_GROUPS, ...BACK_GROUPS, ...SHOULDER_GROUPS, ...ARM_GROUPS],
  fullbody: [...CHEST_GROUPS, ...BACK_GROUPS, ...LEG_GROUPS, ...SHOULDER_GROUPS, ...CORE_GROUPS],
};

/** Minimálny počet cvikov na deň po filtri neplatných exercise_id — inak appka dopĺňa z kandidátov danej kategórie (viď planGenerator.ts). */
export const MIN_EXERCISES_PER_CATEGORY_DAY = 3;

/**
 * Kandidáti patriaci danej kategórii — filter podľa muscle_group, aplikuje sa
 * PO equipment filtri (planTaxonomy.ts), nie namiesto neho. `fullbody` mapuje
 * na väčšinu partií (bez ramien-rúk samostatne); generátor ho pri cviku dňa
 * nefiltruje (viď `dayAllowsAnyExercise`).
 */
export function candidatesForCategory<T extends { muscleGroup: string }>(candidates: T[], category: DayCategory): T[] {
  const groups = DAY_CATEGORY_MUSCLE_GROUPS[category];
  return candidates.filter((c) => groups.includes(c.muscleGroup.trim()));
}

/** Najviac dní v jednom pláne (týždeň). */
export const MAX_PLAN_DAYS = 7;

/** Fullbody deň nemá filter partie — povolí akýkoľvek cvik z poolu. */
export function dayAllowsAnyExercise(category: DayCategory): boolean {
  return category === "fullbody";
}

/** Predvyplnené rozdelenie partií podľa počtu dní — len návrh, tréner ho vždy vidí a môže zmeniť. */
export function defaultDaySplit(days: number): DayCategory[] {
  const n = Math.min(MAX_PLAN_DAYS, Math.max(1, Math.round(days) || 1));
  const splits: Record<number, DayCategory[]> = {
    1: ["fullbody"],
    2: ["upper", "lower"],
    3: ["push", "pull", "legs"],
    4: ["upper", "lower", "upper", "lower"],
    5: ["push", "pull", "legs", "upper", "lower"],
    6: ["push", "pull", "legs", "push", "pull", "legs"],
    7: ["push", "pull", "legs", "push", "pull", "legs", "arms"],
  };
  return [...splits[n]];
}

/**
 * Zmena počtu dní: ak tréner predvolené rozdelenie nemenil, dostane predvolené
 * rozdelenie pre nový počet (3 → 2 dni = horná/dolná, nie push/pull). Inak
 * ponechá zvolené partie pre prvých min(starý, nový) dní a zvyšok doplní
 * z predvoleného rozdelenia pre nový počet.
 */
export function resizeDaySplit(current: DayCategory[], newCount: number): DayCategory[] {
  const target = defaultDaySplit(newCount);
  const untouched = current.length > 0 && defaultDaySplit(current.length).every((cat, i) => current[i] === cat);
  if (untouched) return target;
  return target.map((cat, i) => (i < current.length ? current[i] : cat));
}

/** Validácia zoznamu partií z formulára: 1–7 položiek, každá musí byť známa kategória. */
export function parseDayCategories(raw: unknown): { ok: true; value: DayCategory[] } | { ok: false; reason: "count" | "category" } {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_PLAN_DAYS) return { ok: false, reason: "count" };
  if (!raw.every((c) => typeof c === "string" && (DAY_CATEGORIES as string[]).includes(c))) return { ok: false, reason: "category" };
  return { ok: true, value: raw as DayCategory[] };
}

/** Zjednotenie kandidátov pre všetky zvolené partie (fullbody medzi nimi → celý pool); zachová poradie poolu. */
export function candidatesForCategories<T extends { muscleGroup: string }>(candidates: T[], categories: DayCategory[]): T[] {
  if (categories.some(dayAllowsAnyExercise)) return candidates;
  const groups = new Set(categories.flatMap((c) => DAY_CATEGORY_MUSCLE_GROUPS[c]));
  return candidates.filter((c) => groups.has(c.muscleGroup.trim()));
}
