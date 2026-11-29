import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Locale } from "@/lib/i18n/locales";
import { foodNameForLocale } from "@/lib/foodStaples";
import type { FoodSource, PortalFoodOption } from "@/lib/portal/types";
import { parseIngredients, recipePer100g, recipePerServing, type RecipeIngredient, type RecipeRow, type RecipeTotals } from "@/lib/recipes";
import { isMissingRecipesTable, loadFoods, signRecipeImages } from "@/lib/recipesServer";
import { LIBRARY_COLUMNS, LIBRARY_SELECT_LADDER, libraryTexts, type LibraryRecipeRow } from "@/lib/recipeLibrary";
import { parseImageCredit, type ImageCredit } from "@/lib/recipeImages";
import type { FoodMacros100g } from "@/lib/meals";

// Načítanie receptov pre stránky trénera (zoznam, editor, builder jedálnička). Pred spustením migrácie 0094
// tabuľka chýba → stav "notReady" (stránky ukážu prázdny stav / hlášku, nespadnú).

const RECIPE_COLUMNS =
  "id, trainer_id, name, description, instructions, servings, prep_minutes, image_path, tags, meal_slots, ingredients, visible_to_clients, created_at, updated_at";

export type RecipesStatus = "ok" | "notReady" | "error";

/** Karta receptu v zozname a výbere (bez surovín a postupu — tie sú len v editore). */
export interface RecipeCardData {
  id: string;
  name: string;
  tags: string[];
  mealSlots: string[];
  servings: number;
  prepMinutes: number | null;
  visibleToClients: boolean;
  imageUrl: string | null;
  perServing: RecipeTotals;
  per100g: FoodMacros100g;
}

export function toRecipeCard(row: RecipeRow, imageUrl: string | null): RecipeCardData {
  const ingredients = parseIngredients(row.ingredients);
  return {
    id: row.id,
    name: row.name,
    tags: row.tags ?? [],
    mealSlots: row.meal_slots ?? [],
    servings: row.servings,
    prepMinutes: row.prep_minutes,
    visibleToClients: row.visible_to_clients,
    imageUrl,
    perServing: recipePerServing(ingredients, row.servings),
    per100g: recipePer100g(ingredients),
  };
}

/** Recepty trénera (RLS: vlastné) zoradené podľa názvu, s podpísanými URL fotiek. */
export async function loadTrainerRecipes(
  supabase: SupabaseClient,
  trainerId: string,
): Promise<{ status: RecipesStatus; cards: RecipeCardData[] }> {
  const { data, error } = await supabase.from("recipes").select(RECIPE_COLUMNS).eq("trainer_id", trainerId).order("name");
  if (error) {
    if (isMissingRecipesTable(error)) return { status: "notReady", cards: [] };
    console.error("recipes.loadTrainerRecipes:", error.message);
    return { status: "error", cards: [] };
  }
  const rows = (data ?? []) as unknown as RecipeRow[];
  const urls = await signRecipeImages(rows.map((r) => r.image_path));
  return { status: "ok", cards: rows.map((r) => toRecipeCard(r, r.image_path ? (urls.get(r.image_path) ?? null) : null)) };
}

/** Jeden recept trénera (editor). */
export async function loadTrainerRecipe(
  supabase: SupabaseClient,
  trainerId: string,
  recipeId: string,
): Promise<{ status: RecipesStatus | "missing"; row: RecipeRow | null; ingredients: RecipeIngredient[]; imageUrl: string | null; imageCredit: ImageCredit | null }> {
  // source_url (0095) a image_credit (0096) — pred migráciou stĺpec neexistuje, vtedy sa načíta bez neho
  let res = await supabase.from("recipes").select(`${RECIPE_COLUMNS}, source_url, image_credit`).eq("id", recipeId).eq("trainer_id", trainerId).maybeSingle();
  for (const cols of [`${RECIPE_COLUMNS}, source_url`, RECIPE_COLUMNS]) {
    if (!(res.error && isMissingRecipeLibraryColumns(res.error))) break;
    res = await supabase.from("recipes").select(cols).eq("id", recipeId).eq("trainer_id", trainerId).maybeSingle();
  }
  const { data, error } = res;
  if (error) {
    if (isMissingRecipesTable(error)) return { status: "notReady", row: null, ingredients: [], imageUrl: null, imageCredit: null };
    // zlé UUID v adrese (22P02) = neexistuje
    if (error.code === "22P02") return { status: "missing", row: null, ingredients: [], imageUrl: null, imageCredit: null };
    console.error("recipes.loadTrainerRecipe:", error.message);
    return { status: "error", row: null, ingredients: [], imageUrl: null, imageCredit: null };
  }
  if (!data) return { status: "missing", row: null, ingredients: [], imageUrl: null, imageCredit: null };
  const row = data as unknown as RecipeRow;
  const urls = await signRecipeImages([row.image_path]);
  const imageUrl = row.image_path ? (urls.get(row.image_path) ?? null) : null;
  return { status: "ok", row, ingredients: parseIngredients(row.ingredients), imageUrl, imageCredit: imageUrl ? parseImageCredit(row.image_credit) : null };
}

type FoodRow = {
  id: string;
  name: string;
  name_cs?: string | null;
  source: FoodSource;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  serving_g?: number | null;
  unit_base?: string | null;
  piece_g?: number | null;
  package_g?: number | null;
};

/**
 * Knižnica potravín pre FoodPickerSheet v editore receptu (globálna + vlastné potraviny trénera, bez skenerových
 * produktov 'off'). Stĺpce name_cs (0064) a porcií (0066) sa pri chybe vynechajú — rovnaký postup ako builder jedálnička.
 */
export async function loadTrainerFoodOptions(supabase: SupabaseClient, locale: Locale): Promise<PortalFoodOption[]> {
  const base = "id, name, source, kcal_100g, protein_100g, carbs_100g, fat_100g, serving_g";
  let rows: FoodRow[] | null = null;
  for (const cols of [`${base}, name_cs, unit_base, piece_g, package_g`, `${base}, name_cs`, base]) {
    const res = await supabase.from("foods").select(cols).neq("source", "off").order("name");
    rows = res.data as unknown as FoodRow[] | null;
    if (!res.error) break;
  }
  return (rows ?? []).map((f) => ({
    foodId: f.id,
    name: foodNameForLocale(f, locale),
    kcal100g: Number(f.kcal_100g),
    protein100g: Number(f.protein_100g),
    carbs100g: Number(f.carbs_100g),
    fat100g: Number(f.fat_100g),
    source: f.source,
    servingGrams: f.serving_g ?? null,
    unitBase: f.unit_base === "ml" ? ("ml" as const) : ("g" as const),
    pieceGrams: f.piece_g ?? null,
    packageGrams: f.package_g ?? null,
  }));
}

// ---------------------------------------------------------------- knižnica FitPilot (migrácia 0095)

/** Chýbajú stĺpce z migrácie 0095 (external_id, copied_from, source_url …)? PostgREST: 42703 / PGRST204. */
export function isMissingRecipeLibraryColumns(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42703" || error.code === "PGRST204" || /column .* does not exist|Could not find the .* column/i.test(error.message ?? "");
}

export type LibraryStatus = "ok" | "notReady" | "error";

/** Karta receptu z knižnice FitPilot; `copiedRecipeId` = id vlastnej kópie trénera (ak už recept má). */
export interface LibraryCardData extends RecipeCardData {
  copiedRecipeId: string | null;
}

function toLibraryCard(row: LibraryRecipeRow, locale: Locale, copiedId: string | null, imageUrl: string | null): LibraryCardData {
  const ingredients = parseIngredients(row.ingredients);
  const texts = libraryTexts(row, locale);
  return {
    id: row.id,
    name: texts.name,
    tags: texts.tags,
    mealSlots: row.meal_slots ?? [],
    servings: row.servings,
    prepMinutes: row.prep_minutes,
    visibleToClients: false,
    imageUrl,
    perServing: recipePerServing(ingredients, row.servings),
    per100g: recipePer100g(ingredients),
    copiedRecipeId: copiedId,
  };
}

/** Id vlastných kópií trénera: id originálu → id kópie (najstaršia). */
async function loadCopies(supabase: SupabaseClient, trainerId: string): Promise<Map<string, string>> {
  const { data } = await supabase
    .from("recipes")
    .select("id, copied_from")
    .eq("trainer_id", trainerId)
    .not("copied_from", "is", null)
    .order("created_at", { ascending: false });
  const out = new Map<string, string>();
  for (const r of (data ?? []) as { id: string; copied_from: string }[]) out.set(r.copied_from, r.id);
  return out;
}

/** Recepty knižnice FitPilot (RLS: len Pro/Business tréner). Pred migráciou 0095 → notReady (aj prázdna knižnica po nepodarenom seede). */
export async function loadLibraryRecipes(
  supabase: SupabaseClient,
  trainerId: string,
  locale: Locale,
): Promise<{ status: LibraryStatus; cards: LibraryCardData[] }> {
  // image_path (statická fotka, 0096) je súčasťou selectu; stĺpec existuje od 0094, takže pred 0096 sú fotky len prázdne
  const { data, error } = await supabase.from("recipes").select(`${LIBRARY_COLUMNS}, image_path`).is("trainer_id", null).order("name");
  if (error) {
    if (isMissingRecipesTable(error) || isMissingRecipeLibraryColumns(error)) return { status: "notReady", cards: [] };
    console.error("recipes.loadLibraryRecipes:", error.message);
    return { status: "error", cards: [] };
  }
  const rows = (data ?? []) as unknown as LibraryRecipeRow[];
  if (rows.length === 0) return { status: "notReady", cards: [] };
  const copies = await loadCopies(supabase, trainerId);
  const urls = await signRecipeImages(rows.map((r) => r.image_path));
  return { status: "ok", cards: rows.map((r) => toLibraryCard(r, locale, copies.get(r.id) ?? null, r.image_path ? (urls.get(r.image_path) ?? null) : null)) };
}

/** Jeden recept knižnice pre náhľad + názvy surovín v jazyku používateľa (české názvy z foods.name_cs). */
export async function loadLibraryRecipe(
  supabase: SupabaseClient,
  trainerId: string,
  recipeId: string,
  locale: Locale,
): Promise<
  | { status: "ok"; row: LibraryRecipeRow; ingredients: RecipeIngredient[]; copiedRecipeId: string | null; imageUrl: string | null; imageCredit: ImageCredit | null }
  | { status: "notReady" | "error" | "missing" }
> {
  let res = await supabase.from("recipes").select(LIBRARY_SELECT_LADDER[0]).eq("id", recipeId).is("trainer_id", null).maybeSingle();
  for (const cols of LIBRARY_SELECT_LADDER.slice(1)) {
    if (!(res.error && isMissingRecipeLibraryColumns(res.error))) break;
    res = await supabase.from("recipes").select(cols).eq("id", recipeId).is("trainer_id", null).maybeSingle();
  }
  const { data, error } = res;
  if (error) {
    if (isMissingRecipesTable(error) || isMissingRecipeLibraryColumns(error)) return { status: "notReady" };
    if (error.code === "22P02") return { status: "missing" };
    console.error("recipes.loadLibraryRecipe:", error.message);
    return { status: "error" };
  }
  if (!data) return { status: "missing" };
  const row = data as unknown as LibraryRecipeRow;
  let ingredients = parseIngredients(row.ingredients);
  if (locale === "cs" && ingredients.length > 0) {
    const names = await loadFoods(supabase, ingredients.map((i) => i.food_id));
    ingredients = ingredients.map((i) => {
      const f = names.get(i.food_id);
      return f ? { ...i, food_name: foodNameForLocale(f, locale) } : i;
    });
  }
  const copies = await loadCopies(supabase, trainerId);
  const urls = await signRecipeImages([row.image_path]);
  const imageUrl = row.image_path ? (urls.get(row.image_path) ?? null) : null;
  return { status: "ok", row, ingredients, copiedRecipeId: copies.get(row.id) ?? null, imageUrl, imageCredit: imageUrl ? parseImageCredit(row.image_credit) : null };
}
