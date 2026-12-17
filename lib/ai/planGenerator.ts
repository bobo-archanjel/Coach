// FitPilot — AI blok: generátor tréningového plánu pre trénera (Track "Tréner"
// bod 4/5 v ROADMAP.md). Rovnaký princíp ako lib/ai/exerciseAlternatives.ts —
// appka najprv nájde skutočné cviky z knižnice, model si SMIE vybrať LEN z nich
// (po odpovedi appka vyfiltruje neplatné exercise_id).
//
// feature/ai-treningy-partie: tréner zvolí počet dní a ku KAŽDÉMU dňu partiu
// (`dayCategories`, pozri lib/ai/planCategories.ts). Model sa volá JEDNOU
// požiadavkou pre celý plán; v prompte dostane presne N dní v danom poradí,
// každý s partiou a jej svalovými skupinami. Kandidáti sú equipment-filtrovaný
// pool zúžený na zjednotenie partií zo zvolených dní. Po odpovedi appka
// deterministicky: deň i = i-ty deň odpovede, cviky vyfiltruje na platné ID
// A na kandidátov partie daného dňa (fullbody bez filtra), odstráni duplicity
// v rámci dňa, ohraničí na max 8 a doplní na minimum z poolu partie. Názov
// dňa určuje appka („Deň N — partia“), nie model.
//
// Vybavenie ostáva štrukturálny filter kandidátov (exercises.equipment,
// migrácia 0031, lib/ai/planTaxonomy.ts) — aplikuje sa PRED zúžením na partie.
//
// Draft-then-approve (Product Principle #1 — tréner vždy v kontrole): tento
// modul NEZAPISUJE nič do DB sám. Vráti len navrhnutú štruktúru; server action
// (app/dashboard/treningy/actions.ts) z nej vytvorí bežný `workout_plans`
// (published: false — koncept, presne ako ručne vytvorený plán, 0021) +
// `workout_days`, ktoré sa otvoria v existujúcom PlanBuilderi na plnú editáciu.

import { getTranslations } from "next-intl/server";
import { getUserLocale } from "@/lib/i18n/server";
import { outputLanguageRule } from "./language";
import { getAnthropicClient, AI_MODEL } from "./client";
import { logAiUsage } from "./logUsage";
import type { SupabaseClient } from "@supabase/supabase-js";
import { exerciseFitsEquipment } from "./planTaxonomy";
import {
  type DayCategory,
  DAY_CATEGORY_LABEL_SK,
  DAY_CATEGORY_MUSCLE_GROUPS,
  MIN_EXERCISES_PER_CATEGORY_DAY,
  candidatesForCategories,
  candidatesForCategory,
  dayAllowsAnyExercise,
} from "./planCategories";

export type PlanGoal = "chudnutie" | "hypertrofia" | "sila" | "kondicia";
export type PlanExperience = "zaciatocnik" | "stredne_pokrocily" | "pokrocily";
export type PlanEquipment = "plna_posilnovna" | "domace_vybavenie" | "len_telo";

export interface PlanGeneratorInput {
  trainerId: string;
  clientId: string;
  goal: PlanGoal;
  /** Partia každého dňa v poradí dní (1–7 položiek) — počet dní = dĺžka poľa. */
  dayCategories: DayCategory[];
  experience: PlanExperience;
  equipment: PlanEquipment;
  /** ID z reserveAiSlot() — dokončí sa po volaní modelu (viď lib/ai/rateLimit.ts) */
  reservationId?: string | null;
  /** „Údaje o klientovi“ (lib/ai/planClientContext.ts) — plán sa prispôsobí konkrétnemu klientovi */
  clientContext?: string[];
}

export interface GeneratedExercise {
  exerciseId: string;
  exerciseName: string;
  sets: number;
  reps: string;
  restSeconds: number;
}

export interface GeneratedDay {
  name: string;
  exercises: GeneratedExercise[];
}

export interface GeneratedPlan {
  days: GeneratedDay[];
  /** Deterministická kontrola po vygenerovaní niečo nedotiahla — tréner nech si to overí v koncepte. */
  warnings?: string[];
  /** Len pri jednodňovom pláne — partia + dátum. Chýbajúce = server action použije default názov podľa cieľa. */
  planName?: string;
}

// i18n-ignore-start — popisy pre model (interné pokyny)
const GOAL_LABEL: Record<PlanGoal, string> = {
  chudnutie: "chudnutie (vyšší objem, kratšie pauzy)",
  hypertrofia: "hypertrofia (nárast svalovej hmoty, stredné opakovania 8-12)",
  sila: "sila (nízke opakovania 3-6, dlhšie pauzy, ťažké základné cviky)",
  kondicia: "všeobecná kondícia (vyvážený plán, mierna intenzita)",
};
const EXPERIENCE_LABEL: Record<PlanExperience, string> = {
  zaciatocnik: "začiatočník (jednoduché cviky, nižší objem, technika na prvom mieste)",
  stredne_pokrocily: "stredne pokročilý",
  pokrocily: "pokročilý (vyšší objem/intenzita, môžu byť náročnejšie varianty)",
};
const EQUIPMENT_LABEL: Record<PlanEquipment, string> = {
  plna_posilnovna: "plná posilňovňa (činky, stroje, kladky)",
  domace_vybavenie: "domáce vybavenie (činky/guma, bez strojov)",
  len_telo: "len vlastná váha, bez vybavenia",
};

// i18n-ignore-end
const MUSCLE_GROUP_CANDIDATES_LIMIT = 15; // per svalová partia — drží prompt v rozumnej veľkosti
const MAX_EXERCISES_PER_DAY = 8;

interface CandidateExercise {
  id: string;
  name: string;
  nameSk: string | null;
  muscleGroup: string;
  equipment: string | null;
}

/**
 * Kandidáti naprieč VŠETKÝMI svalovými partiami (nie len jednou ako pri náhrade
 * cviku) — plán musí vedieť pokryť celé telo. Ak je v knižnici vyplnený
 * `equipment` (migrácia 0031 + re-import), kandidáti sa filtrujú podľa úrovne
 * vybavenia klienta PRED promptom. Kým `equipment` nie je doplnený (samé NULL),
 * filter sa vypne a padáme späť na doterajšie správanie (prompt spomenie
 * vybavenie textom). Zúženie tohto spoločného poolu na partie dní rieši
 * `candidatesForCategories` až v `generateWorkoutPlan` — equipment filter a
 * filter partií idú za sebou, nie namiesto seba.
 */
async function fetchCandidateExercises(
  supabase: SupabaseClient,
  equipment: PlanEquipment,
): Promise<{ candidates: CandidateExercise[]; equipmentFiltered: boolean }> {
  const { data: groups } = await supabase
    .from("exercises")
    .select("muscle_group")
    .not("muscle_group", "is", null);
  const distinctGroups = Array.from(new Set((groups ?? []).map((g) => g.muscle_group as string)));

  const results = await Promise.all(
    distinctGroups.map((mg) =>
      supabase
        .from("exercises")
        .select("id, name, name_sk, muscle_group, equipment")
        // Načítaj o niečo viac, nech po equipment filtri zostane rozumný počet.
        .eq("muscle_group", mg)
        // Cviky so slovenským názvom najprv — bez zoradenia DB vrátila ľubovoľných
        // N riadkov a generátor vyberal anglické duplikáty ("Bent Over Barbell Row"),
        // hoci v knižnici je "Veslovanie v predklone" (QA 2026-09-23).
        .order("name_sk", { ascending: true, nullsFirst: false })
        .limit(MUSCLE_GROUP_CANDIDATES_LIMIT * 3),
    ),
  );

  const raw: CandidateExercise[] = [];
  for (const r of results) {
    for (const row of r.data ?? []) {
      raw.push({
        id: row.id,
        name: row.name,
        nameSk: row.name_sk,
        muscleGroup: row.muscle_group,
        equipment: row.equipment ?? null,
      });
    }
  }

  const equipmentDataAvailable = raw.some((c) => c.equipment != null);
  const filtered = equipmentDataAvailable ? raw.filter((c) => exerciseFitsEquipment(c.equipment, equipment)) : raw;

  // Zosekni späť na limit per partia (po filtri, nech partie neprevažuje jedna).
  // Stabilné zoradenie: preložené cviky pred nepreloženými aj po equipment filtri.
  const ordered = [...filtered].sort((a, b) => Number(!a.nameSk?.trim()) - Number(!b.nameSk?.trim()));
  const byGroup = new Map<string, CandidateExercise[]>();
  for (const c of ordered) {
    const list = byGroup.get(c.muscleGroup) ?? [];
    if (list.length < MUSCLE_GROUP_CANDIDATES_LIMIT) {
      list.push(c);
      byGroup.set(c.muscleGroup, list);
    }
  }
  return { candidates: [...byGroup.values()].flat(), equipmentFiltered: equipmentDataAvailable };
}

function formatCandidates(candidates: CandidateExercise[]): string {
  const byGroup = new Map<string, CandidateExercise[]>();
  for (const c of candidates) {
    if (!byGroup.has(c.muscleGroup)) byGroup.set(c.muscleGroup, []);
    byGroup.get(c.muscleGroup)!.push(c);
  }
  const lines: string[] = [];
  for (const [group, list] of byGroup) {
    lines.push(`${group}:`);
    for (const c of list) lines.push(`  - ${c.id} :: ${c.nameSk?.trim() || c.name}`);
  }
  return lines.join("\n");
}

/** Rozumné default série/opakovania/pauza pre cvik doplnený appkou (tréner ich v builderi upraví). */
function defaultsForGoal(goal: PlanGoal): { sets: number; reps: string; restSeconds: number } {
  switch (goal) {
    case "sila":
      return { sets: 4, reps: "4-6", restSeconds: 180 };
    case "hypertrofia":
      return { sets: 3, reps: "8-12", restSeconds: 90 };
    case "chudnutie":
      return { sets: 3, reps: "12-15", restSeconds: 60 };
    case "kondicia":
      return { sets: 3, reps: "10-12", restSeconds: 75 };
  }
}

/** Texty pre trénera (upozornenia, chyby) — messages/<jazyk>/ai.json → plan. */
type PlanMsg = (key: string, values?: Record<string, string | number>) => string;

/**
 * Deterministické doplnenie dňa — ak po filtri neplatných/cudzích exercise_id
 * ostane dňu menej než MIN_EXERCISES_PER_CATEGORY_DAY cvikov, appka doplní
 * z kandidátov jeho partie.
 */
function ensureMinExercises(
  day: GeneratedDay,
  pool: CandidateExercise[],
  goal: PlanGoal,
  msg: PlanMsg,
  dayNo: number,
): { day: GeneratedDay; warning?: string } {
  const used = new Set(day.exercises.map((e) => e.exerciseId));
  const nameById = new Map(pool.map((c) => [c.id, c.nameSk?.trim() || c.name]));
  const def = defaultsForGoal(goal);

  for (const c of pool) {
    if (day.exercises.length >= MIN_EXERCISES_PER_CATEGORY_DAY) break;
    if (used.has(c.id)) continue;
    day.exercises.push({
      exerciseId: c.id,
      exerciseName: nameById.get(c.id) ?? c.name,
      sets: def.sets,
      reps: def.reps,
      restSeconds: def.restSeconds,
    });
    used.add(c.id);
  }

  const warning =
    day.exercises.length < MIN_EXERCISES_PER_CATEGORY_DAY
      ? msg("dayTooFew", { n: dayNo, count: day.exercises.length, min: MIN_EXERCISES_PER_CATEGORY_DAY })
      : undefined;
  return { day, warning };
}

/** Automatický názov jednodňového plánu — partia + dnešný dátum, napr. "Chrbát — 18. 9. 2026". Tréner ho premenuje v PlanBuilderi ako hocijaký iný. */
function singleDayPlanName(categoryLabel: string, msg: PlanMsg): string {
  const d = new Date();
  return msg("singleDayName", { category: categoryLabel, date: `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}` });
}


export type GeneratePlanResult = { plan: GeneratedPlan } | { error: string };

export async function generateWorkoutPlan(
  supabase: SupabaseClient,
  input: PlanGeneratorInput,
): Promise<GeneratePlanResult> {
  const [{ candidates, equipmentFiltered }, locale, tPlan, tl] = await Promise.all([
    fetchCandidateExercises(supabase, input.equipment),
    getUserLocale(),
    getTranslations("ai.plan"),
    getTranslations("labels"),
  ]);
  const msg: PlanMsg = (key, values) => (tPlan as unknown as PlanMsg)(key, values);
  const categoryLabel = (c: DayCategory) => tl(`dayCategory.${c}`);
  if (candidates.length === 0) {
    return { error: msg("emptyLibrary") };
  }

  const dayCategories = input.dayCategories;
  const dayCount = dayCategories.length;
  if (dayCount < 1) return { error: msg("noUsable") };

  // Kandidáti do promptu = equipment-filtrovaný pool zúžený na zjednotenie
  // partií zo zvolených dní (fullbody medzi nimi → celý pool).
  const promptCandidates = candidatesForCategories(candidates, dayCategories);
  if (promptCandidates.length === 0) {
    return { error: msg("emptyCategory", { category: [...new Set(dayCategories)].map(categoryLabel).join(", ") }) };
  }

  const nameById = new Map(promptCandidates.map((c) => [c.id, c.nameSk?.trim() || c.name]));

  // i18n-ignore-start — prompt a schéma nástroja pre model (interné); jazyk názvov dní určuje outputLanguageRule
  const equipmentLine = equipmentFiltered
    ? "Vybavenie: zoznam cvikov nižšie je UŽ vyfiltrovaný podľa dostupného vybavenia klienta — všetky cviky v ňom sú vykonateľné, neriešiš to."
    : `Vybavenie klienta: ${EQUIPMENT_LABEL[input.equipment]}. Vyber cviky, ktoré sa dajú s ním spraviť (odhadni podľa názvu cviku).`;

  const system = [
    "Si asistent trénera vo fitness aplikácii FitPilot. Zostavíš tréningový plán VÝHRADNE z cvikov v priloženom zozname — nikdy nenavrhuj cvik mimo neho.",
    "Ak zoznam obsahuje viac variantov toho istého cviku (napr. slovenský a anglický názov), vyber variant so slovenským názvom.",
    equipmentLine,
    `Vytvor PRESNE ${dayCount} ${dayCount === 1 ? "tréningový deň" : "tréningových dní"} v poradí, v akom sú uvedené nižšie. Každý deň má 4-${MAX_EXERCISES_PER_DAY} cvikov a obsahuje LEN cviky na partiu určenú pre ten deň (cviky na iné partie do dňa nedávaj).`,
    'sets: celé číslo 1-8. rest_seconds: celé číslo 15-300 (sekundy). reps: text (napr. "8-10"). Nastav ich podľa cieľa a skúsenosti (napr. sila = nižšie reps, dlhšie pauzy; hypertrofia = stredné reps 8-12; začiatočník = nižší objem).',
    "Pole name vyplň krátkym popisom dňa — appka ho aj tak nahradí vlastným názvom.",
    outputLanguageRule(locale),
  ].join("\n");

  const userMessageParts: string[] = [`Cieľ klienta: ${GOAL_LABEL[input.goal]}.`];
  userMessageParts.push(`Skúsenosť: ${EXPERIENCE_LABEL[input.experience]}.`);
  if (!equipmentFiltered) userMessageParts.push(`Dostupné vybavenie: ${EQUIPMENT_LABEL[input.equipment]}.`);
  userMessageParts.push("", `Počet tréningových dní: ${dayCount}. Dni v pevnom poradí:`);
  dayCategories.forEach((cat, i) => {
    const groups = dayAllowsAnyExercise(cat) ? "všetky partie" : DAY_CATEGORY_MUSCLE_GROUPS[cat].join(", ");
    userMessageParts.push(`Deň ${i + 1} — ${DAY_CATEGORY_LABEL_SK[cat]} (svalové skupiny: ${groups})`);
  });
  if (input.clientContext && input.clientContext.length > 0) {
    // Cieľ a skúsenosť vyššie zadal tréner (aj pre viacerých klientov naraz) — údaje
    // konkrétneho klienta ich spresňujú; obmedzenia z poznámky trénera majú prednosť.
    userMessageParts.push(
      "",
      "Údaje o klientovi — prispôsob im výber cvikov a objem. Zdravotné obmedzenia a zranenia z poznámky trénera VŽDY rešpektuj (vynechaj cviky, ktoré by ich zaťažovali):",
      ...input.clientContext,
    );
  }
  userMessageParts.push(
    "",
    "Zoznam dostupných cvikov (exercise_id :: názov), zoskupené podľa svalovej partie:",
    formatCandidates(promptCandidates),
  );
  const userMessage = userMessageParts.join("\n");

  const anthropic = getAnthropicClient();

  try {
    const response = await anthropic.messages.create({
      model: AI_MODEL.PLAN_GENERATOR,
      // 7 dní × 8 cvikov × ~60 tokenov + rezerva
      max_tokens: 8192,
      system,
      messages: [{ role: "user", content: userMessage }],
      tools: [
        {
          name: "propose_workout_plan",
          description: "Navrhne tréningový plán rozdelený na dni, zložený výhradne z poskytnutých cvikov.",
          input_schema: {
            type: "object",
            properties: {
              days: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    exercises: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          exercise_id: { type: "string", description: "MUSÍ byť presne jedno z ID zo zoznamu vyššie." },
                          sets: { type: "integer" },
                          reps: { type: "string" },
                          rest_seconds: { type: "integer" },
                        },
                        required: ["exercise_id", "sets", "reps", "rest_seconds"],
                      },
                    },
                  },
                  required: ["name", "exercises"],
                },
              },
            },
            required: ["days"],
          },
        },
      ],
      tool_choice: { type: "tool", name: "propose_workout_plan" },
    });

    // i18n-ignore-end
    const toolUse = response.content.find((b) => b.type === "tool_use");
    if (!toolUse || toolUse.type !== "tool_use") {
      return { error: msg("noProposal") };
    }

    type RawPlan = { days?: unknown };
    let raw = toolUse.input as RawPlan;
    // Pozorované pri dlhších promptoch (viac dní/kandidátov): model občas
    // "days" omylom zabalí ešte raz ako stringifikovaný JSON namiesto
    // priameho poľa. Appka sa nespolieha na to, že tvar sedí napoprvé —
    // skúsi ho rozbaliť, než návrh zahodí ako neočakávaný tvar.
    if (typeof raw.days === "string") {
      try {
        const parsed: unknown = JSON.parse(raw.days);
        raw = Array.isArray(parsed) ? { days: parsed } : (parsed as RawPlan);
      } catch {
        // necháme raw ako je — kontrola nižšie to odchytí ako chybný tvar.
      }
    }
    if (!Array.isArray(raw.days) || raw.days.length === 0) {
      return { error: msg("badShape") };
    }
    const parsedDays = raw.days as { name?: string; exercises?: { exercise_id: string; sets: number; reps: string; rest_seconds: number }[] }[];

    const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));

    const days: GeneratedDay[] = [];
    const warnings: string[] = [];
    dayCategories.forEach((category, i) => {
      const dayNo = i + 1;
      const rawExercises = Array.isArray(parsedDays[i]?.exercises) ? parsedDays[i].exercises! : [];
      // Filter, nie len fallback — cvik s vymysleným ID by v builderi nemal
      // obrázok/inštrukcie; cvik z inej partie by deň rozbil (deň i = partia i).
      const dayPool = dayAllowsAnyExercise(category) ? promptCandidates : candidatesForCategory(promptCandidates, category);
      const allowedIds = new Set(dayPool.map((c) => c.id));
      const seen = new Set<string>();
      const exercises: GeneratedExercise[] = [];
      for (const e of rawExercises) {
        if (exercises.length >= MAX_EXERCISES_PER_DAY) break;
        if (!e || !allowedIds.has(e.exercise_id) || seen.has(e.exercise_id)) continue;
        seen.add(e.exercise_id);
        exercises.push({
          exerciseId: e.exercise_id,
          exerciseName: nameById.get(e.exercise_id) ?? "Cvik",
          sets: clamp(Number(e.sets) || 3, 1, 10),
          reps: String(e.reps ?? "8-12"),
          restSeconds: clamp(Number(e.rest_seconds) || 90, 15, 300),
        });
      }
      const { day, warning } = ensureMinExercises(
        { name: msg("dayName", { n: dayNo, category: categoryLabel(category) }), exercises },
        dayPool,
        input.goal,
        msg,
        dayNo,
      );
      if (day.exercises.length === 0) {
        warnings.push(msg("dayEmpty", { n: dayNo, category: categoryLabel(category) }));
        return;
      }
      if (warning) warnings.push(warning);
      days.push(day);
    });

    if (days.length === 0) {
      return { error: msg("noUsable") };
    }

    await logAiUsage({
      trainerId: input.trainerId,
      clientId: input.clientId,
      kind: "plan_gen",
      model: AI_MODEL.PLAN_GENERATOR,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      reservationId: input.reservationId,
    });

    return {
      plan: {
        days,
        warnings: warnings.length > 0 ? warnings : undefined,
        ...(dayCount === 1 ? { planName: singleDayPlanName(categoryLabel(dayCategories[0]), msg) } : {}),
      },
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.error("generateWorkoutPlan (Claude call):", detail, err);
    // V deve ukáž skutočnú príčinu priamo v UI — generické „skús znova" pri
    // internom nástroji trénera nič nerieši.
    const suffix = process.env.NODE_ENV === "development" ? ` (detail: ${detail})` : "";
    return { error: msg("failed", { suffix }) };
  }
}
