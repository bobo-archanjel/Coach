// FitPilot — Recepty (migrácia 0094). Čisté funkcie (bez Next/Supabase): súčty a makrá receptu, prepočet na
// položku jedálnička, validácia vstupov a cesty obrázkov. Použiteľné na serveri aj v prehliadači (live náhľad
// v editore), testy: e2e/recipes.spec.ts. Rovnaký vzor ako lib/meals.ts.
//
// Model: recept = zoznam surovín (tvar položky jedálnička bez meal_slot) + počet porcií. Do jedálnička sa vkladá
// JEDNA položka (food_id null, recipe_id, recipe_servings) s makrami na 100 g celého receptu, takže všetko, čo
// počíta z kcal_100g × grams (súčty dňa, PDF, AI, prstence, portál), ostáva bez zmeny. Hmotnosť = súčet hmotností
// surovín tak, ako sú zadané (varením sa hmotnosť mení — trénerove gramáže sa berú ako výsledná porcia).

import { MEAL_SLOT_ORDER, type FoodMacros100g, type MealSlot, type ScaledMacros } from "@/lib/meals";
import { isPortionUnit, MAX_PORTION_GRAMS, type BaseUnit, type PortionUnit } from "@/lib/portions";

export const RECIPE_NAME_MAX = 120;
export const RECIPE_DESCRIPTION_MAX = 2000;
export const RECIPE_STEP_MAX = 1000;
export const RECIPE_MAX_STEPS = 40;
export const RECIPE_MAX_INGREDIENTS = 60;
export const RECIPE_MAX_TAGS = 10;
export const RECIPE_TAG_MAX = 30;
export const RECIPE_MAX_SERVINGS = 50;
export const RECIPE_MAX_PREP_MINUTES = 1440;
/** Najviac porcií receptu v jednej položke jedálnička (po 0,5). */
export const RECIPE_MAX_PLAN_SERVINGS = 20;
export const RECIPE_ENTRY_ID_RE = /^[A-Za-z0-9-]{1,64}$/;

/** Surovina receptu — tvar položky jedálnička (MealEntry) bez jedla dňa; makrá sú snapshot z `foods`. */
export interface RecipeIngredient {
  entry_id: string;
  food_id: string;
  food_name: string;
  grams: number;
  portion_unit?: PortionUnit;
  portion_qty?: number;
  portion_base?: BaseUnit;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
}

/** Riadok tabuľky `recipes` (JSONB suroviny ešte nevalidované — viď parseIngredients). */
export interface RecipeRow {
  id: string;
  trainer_id: string;
  name: string;
  description: string | null;
  instructions: string | null;
  servings: number;
  prep_minutes: number | null;
  image_path: string | null;
  tags: string[];
  meal_slots: string[];
  ingredients: unknown;
  visible_to_clients: boolean;
  /** odkaz na pôvodnú stránku pri importovanom recepte (migrácia 0095; pred ňou stĺpec neexistuje) */
  source_url?: string | null;
  /** zdroj fotky (JSONB, migrácia 0096; pred ňou stĺpec neexistuje) — číta sa cez parseImageCredit */
  image_credit?: unknown;
  created_at: string;
  updated_at: string;
}

export interface RecipeTotals {
  grams: number;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Súčet hmotnosti a makier celého receptu (nezaokrúhľuje po surovinách — chyba sa nenačítava). */
export function recipeTotals(ingredients: readonly Pick<RecipeIngredient, "grams" | keyof FoodMacros100g>[]): RecipeTotals {
  let grams = 0;
  let kcal = 0;
  let p = 0;
  let c = 0;
  let f = 0;
  for (const i of ingredients) {
    const k = i.grams / 100;
    grams += i.grams;
    kcal += i.kcal_100g * k;
    p += i.protein_100g * k;
    c += i.carbs_100g * k;
    f += i.fat_100g * k;
  }
  return { grams: round1(grams), kcal: Math.round(kcal), proteinG: round1(p), carbsG: round1(c), fatG: round1(f) };
}

/** Makrá jednej porcie receptu (celok ÷ počet porcií). */
export function recipePerServing(ingredients: readonly RecipeIngredient[], servings: number): RecipeTotals {
  const s = servings > 0 ? servings : 1;
  const t = recipeTotals(ingredients);
  return {
    grams: round1(t.grams / s),
    kcal: Math.round(t.kcal / s),
    proteinG: round1(t.proteinG / s),
    carbsG: round1(t.carbsG / s),
    fatG: round1(t.fatG / s),
  };
}

/** Makrá na 100 g celého receptu (nulová hmotnosť → samé nuly). Presnejšie než súčty: počíta zo surových hodnôt. */
export function recipePer100g(ingredients: readonly RecipeIngredient[]): FoodMacros100g {
  let grams = 0;
  let kcal = 0;
  let p = 0;
  let c = 0;
  let f = 0;
  for (const i of ingredients) {
    const k = i.grams / 100;
    grams += i.grams;
    kcal += i.kcal_100g * k;
    p += i.protein_100g * k;
    c += i.carbs_100g * k;
    f += i.fat_100g * k;
  }
  if (grams <= 0) return { kcal_100g: 0, protein_100g: 0, carbs_100g: 0, fat_100g: 0 };
  const per = 100 / grams;
  return {
    kcal_100g: round2(kcal * per),
    protein_100g: round2(p * per),
    carbs_100g: round2(c * per),
    fat_100g: round2(f * per),
  };
}

/** Je počet porcií v jedálničku platný (0,5 … 20, krok 0,5)? */
export function isValidPlanServings(n: unknown): n is number {
  return isNum(n) && n >= 0.5 && n <= RECIPE_MAX_PLAN_SERVINGS && Math.abs(n * 2 - Math.round(n * 2)) < 1e-9;
}

export interface RecipePlanFields extends FoodMacros100g {
  /** hmotnosť zapísanej položky = gramáž porcie × počet porcií */
  grams: number;
  recipe_servings: number;
}

/**
 * Polia položky jedálnička pre `plannedServings` porcií receptu; null = neplatné (zlé porcie, prázdny recept,
 * hmotnosť nad limit položky). Server tým prepočítava makrá z DB, nikdy z prehliadača.
 */
export function recipePlanFields(ingredients: readonly RecipeIngredient[], servings: number, plannedServings: number): RecipePlanFields | null {
  if (!isValidPlanServings(plannedServings) || !(servings > 0)) return null;
  const total = recipeTotals(ingredients);
  if (total.grams <= 0) return null;
  const grams = round1((total.grams / servings) * plannedServings);
  if (grams <= 0 || grams > MAX_PORTION_GRAMS) return null;
  return { ...recipePer100g(ingredients), grams, recipe_servings: plannedServings };
}

/** Suroviny prepočítané na iný počet porcií (karta receptu u klienta: „2 porcie“ = 2× suroviny na 1 porciu). */
export function scaleIngredients(ingredients: readonly RecipeIngredient[], factor: number): RecipeIngredient[] {
  if (!isNum(factor) || factor <= 0) return [];
  return ingredients.map((i) => ({
    ...i,
    grams: round1(i.grams * factor),
    ...(i.portion_qty != null ? { portion_qty: round2(i.portion_qty * factor) } : {}),
  }));
}

/** Suroviny jednej porcie × plánované porcie (gramy z receptu pre `servings` porcií → pre `planned` porcií). */
export function ingredientsForPlanned(ingredients: readonly RecipeIngredient[], servings: number, planned: number): RecipeIngredient[] {
  return scaleIngredients(ingredients, servings > 0 ? planned / servings : 0);
}

/** Postup (text, krok na riadok) → kroky bez prázdnych riadkov. */
export function splitSteps(instructions: string | null | undefined): string[] {
  return (instructions ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function joinSteps(steps: readonly string[]): string {
  return steps
    .map((s) => s.replace(/\s*[\r\n]+\s*/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** Surovina z JSONB: neplatné položky sa zahodia (DB je len úložisko, nie dôkaz tvaru). */
export function parseIngredients(raw: unknown): RecipeIngredient[] {
  if (!Array.isArray(raw)) return [];
  const out: RecipeIngredient[] = [];
  for (const [idx, e] of raw.entries()) {
    if (!e || typeof e !== "object") continue;
    const o = e as Record<string, unknown>;
    if (!isNum(o.grams) || o.grams <= 0) continue;
    if (typeof o.food_name !== "string" || !o.food_name) continue;
    out.push({
      entry_id: typeof o.entry_id === "string" && RECIPE_ENTRY_ID_RE.test(o.entry_id) ? o.entry_id : `i${idx}`,
      food_id: typeof o.food_id === "string" ? o.food_id : "",
      food_name: o.food_name,
      grams: o.grams,
      ...(isPortionUnit(o.portion_unit) && isNum(o.portion_qty) && o.portion_qty > 0
        ? { portion_unit: o.portion_unit, portion_qty: o.portion_qty, portion_base: o.portion_base === "ml" ? ("ml" as const) : ("g" as const) }
        : {}),
      kcal_100g: isNum(o.kcal_100g) ? o.kcal_100g : 0,
      protein_100g: isNum(o.protein_100g) ? o.protein_100g : 0,
      carbs_100g: isNum(o.carbs_100g) ? o.carbs_100g : 0,
      fat_100g: isNum(o.fat_100g) ? o.fat_100g : 0,
    });
  }
  return out;
}

export function isMealSlot(v: unknown): v is MealSlot {
  return typeof v === "string" && (MEAL_SLOT_ORDER as readonly string[]).includes(v);
}

export type RecipeErrorCode =
  | "nameRequired"
  | "nameTooLong"
  | "descriptionTooLong"
  | "stepTooLong"
  | "tooManySteps"
  | "servingsRange"
  | "prepRange"
  | "tooManyTags"
  | "tagTooLong"
  | "slotInvalid"
  | "ingredientsRequired"
  | "tooManyIngredients";

export interface RecipeInput {
  name: string;
  description: string | null;
  steps: string[];
  servings: number;
  prepMinutes: number | null;
  tags: string[];
  mealSlots: MealSlot[];
  visibleToClients: boolean;
}

export type RecipeValidation = { ok: true; value: RecipeInput } | { ok: false; code: RecipeErrorCode };

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** Validácia textových a číselných polí receptu (suroviny overuje server proti DB zvlášť). */
export function validateRecipeInput(raw: {
  name: unknown;
  description: unknown;
  steps: unknown;
  servings: unknown;
  prepMinutes: unknown;
  tags: unknown;
  mealSlots: unknown;
  visibleToClients: unknown;
  ingredientCount: number;
}): RecipeValidation {
  const name = clean(raw.name);
  if (!name) return { ok: false, code: "nameRequired" };
  if ([...name].length > RECIPE_NAME_MAX) return { ok: false, code: "nameTooLong" };

  const description = typeof raw.description === "string" ? raw.description.replace(/\r\n/g, "\n").trim() : "";
  if ([...description].length > RECIPE_DESCRIPTION_MAX) return { ok: false, code: "descriptionTooLong" };

  const stepsIn = Array.isArray(raw.steps) ? raw.steps : [];
  const steps = stepsIn.map((s) => (typeof s === "string" ? s.replace(/\s*[\r\n]+\s*/g, " ").trim() : "")).filter(Boolean);
  if (steps.length > RECIPE_MAX_STEPS) return { ok: false, code: "tooManySteps" };
  if (steps.some((s) => [...s].length > RECIPE_STEP_MAX)) return { ok: false, code: "stepTooLong" };

  const servings = Number(raw.servings);
  if (!Number.isInteger(servings) || servings < 1 || servings > RECIPE_MAX_SERVINGS) return { ok: false, code: "servingsRange" };

  let prepMinutes: number | null = null;
  if (raw.prepMinutes !== null && raw.prepMinutes !== undefined && String(raw.prepMinutes).trim() !== "") {
    const m = Number(raw.prepMinutes);
    if (!Number.isInteger(m) || m < 1 || m > RECIPE_MAX_PREP_MINUTES) return { ok: false, code: "prepRange" };
    prepMinutes = m;
  }

  const tagsIn = Array.isArray(raw.tags) ? raw.tags : [];
  const tags: string[] = [];
  for (const t of tagsIn) {
    const tag = clean(t).replace(/^#/, "");
    if (!tag) continue;
    if ([...tag].length > RECIPE_TAG_MAX) return { ok: false, code: "tagTooLong" };
    if (!tags.some((x) => x.toLowerCase() === tag.toLowerCase())) tags.push(tag);
  }
  if (tags.length > RECIPE_MAX_TAGS) return { ok: false, code: "tooManyTags" };

  const slotsIn = Array.isArray(raw.mealSlots) ? raw.mealSlots : [];
  if (!slotsIn.every(isMealSlot)) return { ok: false, code: "slotInvalid" };
  const mealSlots = MEAL_SLOT_ORDER.filter((s) => (slotsIn as string[]).includes(s));

  if (raw.ingredientCount > RECIPE_MAX_INGREDIENTS) return { ok: false, code: "tooManyIngredients" };
  if (raw.ingredientCount < 1) return { ok: false, code: "ingredientsRequired" };

  return {
    ok: true,
    value: { name, description: description || null, steps, servings, prepMinutes, tags, mealSlots, visibleToClients: raw.visibleToClients === true },
  };
}

// ---------- snapshot obsahu receptu v položke jedálnička ----------

/**
 * Obsah receptu zmrazený v čase pridania do jedálnička (tvar v `meal_days.meals[].recipe_snapshot`). Karta receptu u klienta
 * sa vykresľuje z neho, takže suroviny a postup sedia s gramážou a makrami položky aj po neskoršej úprave receptu.
 * Obrázok je len cesta v buckete (URL sa podpisuje pri čítaní).
 */
export interface RecipeSnapshot {
  name: string;
  /** počet porcií, na ktoré je recept napísaný (suroviny sú za toľko porcií) */
  servings: number;
  prep_minutes: number | null;
  description: string | null;
  steps: string[];
  ingredients: { name: string; grams: number; portion_unit?: PortionUnit; portion_qty?: number; portion_base?: BaseUnit }[];
  image_path: string | null;
  /** zdroj fotky (JSONB ako v tabuľke recipes, číta sa cez parseImageCredit) */
  image_credit?: unknown;
}

const SNAPSHOT_IMAGE_RE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$|^static:recipes\/library\/[a-z0-9-]{1,80}\.webp$/;

const trimTo = (v: unknown, max: number) => (typeof v === "string" ? [...v.trim()].slice(0, max).join("") : "");

/** Snapshot z riadku receptu v DB (server ho robí pri pridaní položky do jedálnička). */
export function buildRecipeSnapshot(recipe: {
  name: string;
  servings: number;
  description?: string | null;
  instructions?: string | null;
  prep_minutes?: number | null;
  image_path?: string | null;
  image_credit?: unknown;
  ingredients: unknown;
}): RecipeSnapshot {
  return {
    name: recipe.name,
    servings: recipe.servings,
    prep_minutes: recipe.prep_minutes ?? null,
    description: recipe.description ?? null,
    steps: splitSteps(recipe.instructions),
    ingredients: parseIngredients(recipe.ingredients).map((i) => ({
      name: i.food_name,
      grams: i.grams,
      ...(i.portion_unit && i.portion_qty ? { portion_unit: i.portion_unit, portion_qty: i.portion_qty, portion_base: i.portion_base ?? ("g" as const) } : {}),
    })),
    image_path: recipe.image_path ?? null,
    ...(recipe.image_credit ? { image_credit: recipe.image_credit } : {}),
  };
}

/**
 * Overí a oreže snapshot z JSONB / z prehliadača (limity ako pri recepte); neplatný tvar → null. Nikdy nehádže —
 * zlý snapshot len znamená, že karta sa vráti k živému receptu.
 */
export function parseRecipeSnapshot(raw: unknown): RecipeSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const name = trimTo(o.name, RECIPE_NAME_MAX);
  if (!name || !isNum(o.servings) || o.servings <= 0 || o.servings > RECIPE_MAX_SERVINGS) return null;
  if (!Array.isArray(o.ingredients) || o.ingredients.length === 0) return null;
  const ingredients: RecipeSnapshot["ingredients"] = [];
  for (const e of o.ingredients.slice(0, RECIPE_MAX_INGREDIENTS)) {
    if (!e || typeof e !== "object") continue;
    const i = e as Record<string, unknown>;
    const iname = trimTo(i.name, RECIPE_NAME_MAX);
    if (!iname || !isNum(i.grams) || i.grams <= 0 || i.grams > MAX_PORTION_GRAMS * RECIPE_MAX_SERVINGS) continue;
    ingredients.push({
      name: iname,
      grams: round1(i.grams),
      ...(isPortionUnit(i.portion_unit) && isNum(i.portion_qty) && i.portion_qty > 0 && i.portion_qty <= 100000
        ? { portion_unit: i.portion_unit, portion_qty: round2(i.portion_qty), portion_base: i.portion_base === "ml" ? ("ml" as const) : ("g" as const) }
        : {}),
    });
  }
  if (ingredients.length === 0) return null;
  const steps = Array.isArray(o.steps) ? o.steps.map((s) => trimTo(s, RECIPE_STEP_MAX)).filter(Boolean).slice(0, RECIPE_MAX_STEPS) : [];
  const description = trimTo(o.description, RECIPE_DESCRIPTION_MAX);
  const prep = isNum(o.prep_minutes) && Number.isInteger(o.prep_minutes) && o.prep_minutes >= 1 && o.prep_minutes <= RECIPE_MAX_PREP_MINUTES ? o.prep_minutes : null;
  const imagePath = typeof o.image_path === "string" && SNAPSHOT_IMAGE_RE.test(o.image_path) ? o.image_path : null;
  const credit = imagePath && o.image_credit && typeof o.image_credit === "object" ? o.image_credit : undefined;
  return {
    name,
    servings: o.servings,
    prep_minutes: prep,
    description: description || null,
    steps,
    ingredients,
    image_path: imagePath,
    ...(credit ? { image_credit: credit } : {}),
  };
}

// ---------- fotky (bucket `recipes`) ----------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Cesta objektu: `<trainerId>/<uuid>.webp` — názov vždy generuje server. */
export function recipeImagePath(trainerId: string, uuid: string): string {
  return `${trainerId}/${uuid}.webp`;
}

/** Patrí cesta (z DB) danému trénerovi a má očakávaný tvar? Stráž pred mazaním cudzích súborov. */
export function isOwnRecipeImagePath(trainerId: string, path: string | null | undefined): boolean {
  if (!path) return false;
  const m = /^([0-9a-f-]{36})\/([0-9a-f-]{36})\.webp$/.exec(path);
  return Boolean(m && m[1] === trainerId && UUID_RE.test(m[1]) && UUID_RE.test(m[2]));
}

/** Makrá položky receptu pre zobrazenie (rovnaký prepočet ako scaleFoodMacros, ale z celých surovín). */
export function ingredientMacros(i: RecipeIngredient): ScaledMacros {
  const k = i.grams / 100;
  return {
    kcal: Math.round(i.kcal_100g * k),
    proteinG: round1(i.protein_100g * k),
    carbsG: round1(i.carbs_100g * k),
    fatG: round1(i.fat_100g * k),
  };
}
