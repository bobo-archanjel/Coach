import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Locale } from "@/lib/i18n/locales";
import { foodNameForLocale } from "@/lib/foodStaples";
import type { FoodSource, PortalFoodOption } from "@/lib/portal/types";
import { parseIngredients, recipePer100g, recipePerServing, type RecipeIngredient, type RecipeRow, type RecipeTotals } from "@/lib/recipes";
import { isMissingRecipesTable, signRecipeImages } from "@/lib/recipesServer";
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
): Promise<{ status: RecipesStatus | "missing"; row: RecipeRow | null; ingredients: RecipeIngredient[]; imageUrl: string | null }> {
  const { data, error } = await supabase.from("recipes").select(RECIPE_COLUMNS).eq("id", recipeId).eq("trainer_id", trainerId).maybeSingle();
  if (error) {
    if (isMissingRecipesTable(error)) return { status: "notReady", row: null, ingredients: [], imageUrl: null };
    // zlé UUID v adrese (22P02) = neexistuje
    if (error.code === "22P02") return { status: "missing", row: null, ingredients: [], imageUrl: null };
    console.error("recipes.loadTrainerRecipe:", error.message);
    return { status: "error", row: null, ingredients: [], imageUrl: null };
  }
  if (!data) return { status: "missing", row: null, ingredients: [], imageUrl: null };
  const row = data as unknown as RecipeRow;
  const urls = await signRecipeImages([row.image_path]);
  return { status: "ok", row, ingredients: parseIngredients(row.ingredients), imageUrl: row.image_path ? (urls.get(row.image_path) ?? null) : null };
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
