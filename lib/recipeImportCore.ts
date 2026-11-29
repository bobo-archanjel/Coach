// FitPilot — import receptu (text / odkaz): čisté funkcie bez Next/Supabase/AI. Výstup modelu je NEDÔVERYHODNÝ vstup
// (cudzí text mohol obsahovať prompt injection), preto sa tu prísne validuje a normalizuje a makrá surovín sa
// NIKDY nebrali z modelu — server ich dotiahne z DB (snapshot). Testy: e2e/recipeImport.spec.ts.

import { replaceUnsafeChars } from "@/lib/textSafety";

import { MEAL_SLOT_ORDER, type MealSlot } from "@/lib/meals";
import { MAX_PORTION_GRAMS } from "@/lib/portions";
import {
  RECIPE_DESCRIPTION_MAX,
  RECIPE_MAX_INGREDIENTS,
  RECIPE_MAX_PREP_MINUTES,
  RECIPE_MAX_SERVINGS,
  RECIPE_MAX_STEPS,
  RECIPE_MAX_TAGS,
  RECIPE_NAME_MAX,
  RECIPE_STEP_MAX,
  RECIPE_TAG_MAX,
  type RecipeIngredient,
} from "@/lib/recipes";
import type { ParsedJsonLdRecipe } from "@/lib/recipeJsonLd";

/** Najviac znakov vloženého textu receptu (text aj text stránky pre AI). */
export const IMPORT_TEXT_MAX = 15_000;
/** Najviac znakov vloženého textu pred čistením (po vyčistení bielych znakov sa orezáva na IMPORT_TEXT_MAX). */
export const IMPORT_TEXT_RAW_MAX = 30_000;
export const IMPORT_TEXT_MIN = 20;
/** Najviac znakov jedného riadku suroviny (originál zo zdroja). */
export const IMPORT_LINE_MAX = 200;

export type ImportErrorCode =
  | "notSignedIn"
  | "invalidUrl"
  | "urlBlocked"
  | "fetchFailed"
  | "fetchTimeout"
  | "fetchTooLarge"
  | "fetchNotHtml"
  | "textTooShort"
  | "textTooLong"
  | "noRecipe"
  | "tooManyIngredients"
  | "aiNotConfigured"
  | "aiLimit"
  | "aiBusy"
  | "aiFailed"
  | "notReady"
  | "tooManyRequests";

// ---------------------------------------------------------------- vstup pre model

/** Text z cudzieho zdroja do <data> bloku: bez riadiacich a neviditeľných znakov a ostrých zátvoriek, riadky zachované. */
export function sanitizeSourceText(raw: string, max = IMPORT_TEXT_MAX): string {
  const cleaned = replaceUnsafeChars(raw)
    .replace(/\r\n?/g, "\n")
    .replace(/[<>]/g, " ")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[^\S\n]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return [...cleaned].slice(0, max).join("");
}

/** Zhrnie rozparsovaný JSON-LD recept do textu pre model (pole po poli, riadok po riadku). */
export function jsonLdToSourceText(r: ParsedJsonLdRecipe): string {
  const lines: string[] = [];
  if (r.name) lines.push(`Názov: ${r.name}`);
  if (r.description) lines.push(`Popis: ${r.description}`);
  if (r.servings) lines.push(`Porcie: ${r.servings}`);
  if (r.minutes) lines.push(`Čas: ${r.minutes} min`);
  lines.push("Suroviny:", ...r.ingredients.map((i) => `- ${i}`));
  lines.push("Postup:", ...r.steps.map((s, i) => `${i + 1}. ${s}`));
  return sanitizeSourceText(lines.join("\n"));
}

// ---------------------------------------------------------------- výstup modelu (validácia)

/** Jeden riadok suroviny od modelu po validácii: `foodId` je len tvrdenie (overí sa v DB), `grams` null = neznáme. */
export interface AiIngredientLine {
  original: string;
  foodId: string | null;
  grams: number | null;
}

export interface ParsedAiRecipe {
  name: string;
  description: string;
  steps: string[];
  servings: number;
  prepMinutes: number | null;
  mealSlots: MealSlot[];
  tags: string[];
  lines: AiIngredientLine[];
}

export type AiParseResult = { ok: true; recipe: ParsedAiRecipe } | { ok: false; code: "invalid" | "noRecipe" | "tooManyIngredients" };

const oneLine = (v: unknown, max: number): string =>
  typeof v === "string"
    ? [...replaceUnsafeChars(v).replace(/[<>]/g, " ").replace(/\s+/g, " ").trim()].slice(0, max).join("")
    : "";

const multiLine = (v: unknown, max: number): string =>
  typeof v === "string"
    ? [...replaceUnsafeChars(v.replace(/\r\n?/g, "\n")).replace(/[<>]/g, " ").trim()].slice(0, max).join("")
    : "";

/**
 * Prísna validácia výstupu nástroja submit_recipe. `knownRefs` = ref (F1, F2 …) → foods.id z výsledkov hľadania
 * v tomto behu; model môže vybrať LEN ref, ktorý reálne dostal (vymyslený ref = nespárované). Dĺžky sa orezávajú,
 * štruktúrne chyby (nie objekt, počet surovín/krokov mimo limitov, porcie mimo 1…50) sa zamietajú.
 */
export function parseAiRecipe(raw: unknown, knownRefs: ReadonlyMap<string, string>): AiParseResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, code: "invalid" };
  const o = raw as Record<string, unknown>;
  if (o.is_recipe === false) return { ok: false, code: "noRecipe" };

  const name = oneLine(o.name, RECIPE_NAME_MAX);
  if (!name) return { ok: false, code: "invalid" };

  if (!Array.isArray(o.ingredients) || o.ingredients.length === 0) return { ok: false, code: "noRecipe" };
  if (o.ingredients.length > RECIPE_MAX_INGREDIENTS) return { ok: false, code: "tooManyIngredients" };

  const stepsIn = o.steps === undefined || o.steps === null ? [] : o.steps;
  if (!Array.isArray(stepsIn) || stepsIn.length > RECIPE_MAX_STEPS) return { ok: false, code: "invalid" };
  const steps = stepsIn.map((s) => oneLine(s, RECIPE_STEP_MAX)).filter(Boolean);

  const servingsNum = typeof o.servings === "number" ? o.servings : Number(o.servings);
  // neznáme / nulové porcie = 1; nezmyselne veľké číslo = chyba (model si nemal čo vymýšľať)
  const servings = Number.isFinite(servingsNum) ? Math.max(1, Math.round(servingsNum)) : 1;
  if (servings > RECIPE_MAX_SERVINGS) return { ok: false, code: "invalid" };

  let prepMinutes: number | null = null;
  const prepNum = typeof o.prep_minutes === "number" ? o.prep_minutes : Number(o.prep_minutes);
  if (o.prep_minutes !== null && o.prep_minutes !== undefined && Number.isFinite(prepNum)) {
    const m = Math.round(prepNum);
    if (m >= 1 && m <= RECIPE_MAX_PREP_MINUTES) prepMinutes = m;
  }

  const slotsIn = Array.isArray(o.meal_slots) ? o.meal_slots : [];
  const mealSlots = MEAL_SLOT_ORDER.filter((s) => slotsIn.includes(s));

  const tags: string[] = [];
  for (const t of Array.isArray(o.tags) ? o.tags : []) {
    const tag = oneLine(t, RECIPE_TAG_MAX).replace(/^#/, "");
    if (tag && !tags.some((x) => x.toLowerCase() === tag.toLowerCase())) tags.push(tag);
    if (tags.length >= RECIPE_MAX_TAGS) break;
  }

  const lines: AiIngredientLine[] = [];
  for (const item of o.ingredients) {
    if (!item || typeof item !== "object") continue;
    const it = item as Record<string, unknown>;
    const original = oneLine(it.original, IMPORT_LINE_MAX);
    if (!original) continue;
    const ref = typeof it.food_ref === "string" ? it.food_ref.trim() : "";
    const foodId = ref ? (knownRefs.get(ref) ?? null) : null;
    const g = typeof it.grams === "number" ? it.grams : Number(it.grams);
    const grams = Number.isFinite(g) && g > 0 && g <= MAX_PORTION_GRAMS ? Math.round(g * 10) / 10 : null;
    lines.push({ original, foodId, grams });
  }
  if (lines.length === 0) return { ok: false, code: "noRecipe" };

  return {
    ok: true,
    recipe: { name, description: multiLine(o.description, RECIPE_DESCRIPTION_MAX), steps, servings, prepMinutes, mealSlots, tags, lines },
  };
}

// ---------------------------------------------------------------- koncept pre editor

/** Surovina, ktorú model nevedel spárovať s našou potravinou (alebo nemá platnú gramáž) — tréner ju vyberie ručne. */
export interface UnmatchedIngredient {
  entry_id: string;
  original: string;
  /** odhad gramáže od modelu (len nápoveda; null = neznáma) */
  grams: number | null;
}

/** Potravina z DB (čítaná pod session trénera) pre snapshot makier; názov už v jazyku trénera. */
export interface FoodSnapshotRow {
  id: string;
  name: string;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  /** základná jednotka potraviny (ml pri nápojoch) — množstvo sa v editore zobrazí v ml */
  unit_base?: "g" | "ml";
}

export interface ImportDraft {
  name: string;
  description: string;
  steps: string[];
  servings: number;
  prepMinutes: number | null;
  mealSlots: MealSlot[];
  tags: string[];
  /** adresa zdroja (len pri importe z odkazu) */
  sourceUrl: string | null;
  ingredients: RecipeIngredient[];
  unmatched: UnmatchedIngredient[];
  /** počet riadkov surovín v zdroji (spárované + nespárované) */
  totalLines: number;
}

/**
 * Z overeného výstupu modelu a potravín načítaných z DB zloží koncept. Surovina je spárovaná len ak jej food_id
 * v DB reálne existuje (a je čitateľná trénerom — načítané pod jeho session) a gramáž je platná; makrá a názov
 * pochádzajú výhradne z `foods` (model ich nedodáva). Všetko ostatné je nespárované.
 */
export function buildImportDraft(
  recipe: ParsedAiRecipe,
  foods: ReadonlyMap<string, FoodSnapshotRow>,
  sourceUrl: string | null,
  makeId: (index: number) => string,
): ImportDraft {
  const ingredients: RecipeIngredient[] = [];
  const unmatched: UnmatchedIngredient[] = [];
  recipe.lines.forEach((line, idx) => {
    const food = line.foodId ? foods.get(line.foodId) : undefined;
    if (food && line.grams !== null) {
      ingredients.push({
        entry_id: makeId(idx),
        food_id: food.id,
        food_name: food.name,
        grams: line.grams,
        ...(food.unit_base === "ml" ? { portion_unit: "ml" as const, portion_qty: line.grams, portion_base: "ml" as const } : {}),
        kcal_100g: Number(food.kcal_100g),
        protein_100g: Number(food.protein_100g),
        carbs_100g: Number(food.carbs_100g),
        fat_100g: Number(food.fat_100g),
      });
    } else {
      unmatched.push({ entry_id: makeId(idx), original: line.original, grams: line.grams });
    }
  });
  return {
    name: recipe.name,
    description: recipe.description,
    steps: recipe.steps,
    servings: recipe.servings,
    prepMinutes: recipe.prepMinutes,
    mealSlots: recipe.mealSlots,
    tags: recipe.tags,
    sourceUrl,
    ingredients,
    unmatched,
    totalLines: recipe.lines.length,
  };
}

/** Odkaz zdroja pre uloženie: len http/https, najviac 500 znakov, bez prihlasovacích údajov; inak null. */
export function normalizeSourceUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text || text.length > 500) return null;
  try {
    const u = new URL(text);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password) return null;
    return u.toString().length <= 500 ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Doména zdroja na zobrazenie („Zdroj: example.com“). */
export function sourceDomain(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
