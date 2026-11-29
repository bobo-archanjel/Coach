// FitPilot — knižnica receptov v portáli klienta: čisté funkcie (bez Next/Supabase). Prepočet na zvolený počet
// porcií, predvolené jedlo dňa, hľadanie a filter, polia zápisu do denníka. Testy: e2e/recipes-portal.spec.ts.

import type { MealSlot } from "@/lib/meals";
import { MEAL_SLOT_ORDER } from "@/lib/meals";
import { recipePer100g, recipePerServing, RECIPE_MAX_PLAN_SERVINGS, type RecipeIngredient, type RecipeTotals } from "@/lib/recipes";

export const PORTAL_SERVINGS_MIN = 0.5;
export const PORTAL_SERVINGS_MAX = RECIPE_MAX_PLAN_SERVINGS;
export const PORTAL_SERVINGS_STEP = 0.5;
/** Strop hmotnosti jedného zápisu do denníka (rovnaký ako addFoodLogAction). */
export const DIARY_MAX_GRAMS = 5000;

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Počet porcií orezaný na 0,5 … 20 a zaokrúhlený na najbližšie 0,5 (neplatné → 1). */
export function clampServings(n: number): number {
  if (!Number.isFinite(n)) return 1;
  const stepped = Math.round(n / PORTAL_SERVINGS_STEP) * PORTAL_SERVINGS_STEP;
  return Math.min(PORTAL_SERVINGS_MAX, Math.max(PORTAL_SERVINGS_MIN, stepped));
}

/** O krok viac / menej porcií (dir = +1 / −1). */
export function stepServings(current: number, dir: 1 | -1): number {
  return clampServings(clampServings(current) + dir * PORTAL_SERVINGS_STEP);
}

/** Násobiteľ surovín: recept je napísaný na `recipeServings` porcií, klient chce `chosen`. */
export function servingsFactor(recipeServings: number, chosen: number): number {
  return recipeServings > 0 ? chosen / recipeServings : 0;
}

export interface ServingMacros {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  grams: number;
}

/** Makrá a hmotnosť pre `chosen` porcií (z makier jednej porcie). */
export function macrosForServings(perServing: RecipeTotals, chosen: number): ServingMacros {
  return {
    kcal: Math.round(perServing.kcal * chosen),
    proteinG: round1(perServing.proteinG * chosen),
    carbsG: round1(perServing.carbsG * chosen),
    fatG: round1(perServing.fatG * chosen),
    grams: round1(perServing.grams * chosen),
  };
}

export interface DiaryLogFields {
  grams: number;
  portion_qty: number;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
}

/**
 * Polia zápisu „Zjedol som“ do denníka: hmotnosť = gramáž porcie × porcie, makrá na 100 g celého receptu.
 * null = neplatné (porcie mimo rozsahu, prázdny recept, hmotnosť nad limit denníka).
 */
export function diaryLogFields(ingredients: readonly RecipeIngredient[], recipeServings: number, chosen: number): DiaryLogFields | null {
  if (!(chosen >= PORTAL_SERVINGS_MIN) || chosen > PORTAL_SERVINGS_MAX || Math.abs(chosen * 2 - Math.round(chosen * 2)) > 1e-9) return null;
  const per = recipePerServing(ingredients, recipeServings);
  if (per.grams <= 0) return null;
  const grams = round1(per.grams * chosen);
  if (grams <= 0 || grams > DIARY_MAX_GRAMS) return null;
  const m = recipePer100g(ingredients);
  return { grams, portion_qty: round2(chosen), ...m };
}

/** Jedlo dňa podľa hodiny (0–23). */
export function slotForHour(hour: number): MealSlot {
  if (hour < 10) return "ranajky";
  if (hour < 12) return "desiata";
  if (hour < 15) return "obed";
  if (hour < 18) return "olovrant";
  return "vecera";
}

/**
 * Predvolené jedlo dňa pre „Zjedol som“: jedlo podľa času, ak ho recept uvádza (alebo nemá určené jedlá);
 * inak prvé jedlo receptu; inak jedlo podľa času.
 */
export function defaultSlot(hour: number, recipeSlots: readonly string[]): MealSlot {
  const valid = MEAL_SLOT_ORDER.filter((s) => recipeSlots.includes(s));
  const byTime = slotForHour(hour);
  if (valid.length === 0 || valid.includes(byTime)) return byTime;
  return valid[0];
}

/** Bez diakritiky a malými písmenami (hľadanie „kuracie“ nájde „Kuracie“, „Šošovica“ ← „sosovica“). */
export function normalizeSearch(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Zoznam podľa názvu (a štítkov) a jedla dňa; prázdny dopyt / null jedlo = bez filtra. */
export function filterRecipes<T extends { name: string; tags: readonly string[]; mealSlots: readonly string[] }>(
  list: readonly T[],
  query: string,
  slot: string | null,
): T[] {
  const q = normalizeSearch(query);
  return list.filter((r) => {
    if (slot && !r.mealSlots.includes(slot)) return false;
    if (!q) return true;
    return normalizeSearch(r.name).includes(q) || r.tags.some((t) => normalizeSearch(t).includes(q));
  });
}
