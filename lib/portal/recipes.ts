import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getUserLocale } from "@/lib/i18n/server";
import { libraryTexts, type LibraryRecipeRow } from "@/lib/recipeLibrary";
import { parseIngredients, recipePerServing } from "@/lib/recipes";
import { isMissingRecipesTable, signRecipeImages } from "@/lib/recipesServer";
import { parseImageCredit } from "@/lib/recipeImages";
import { isMissingColumn } from "@/lib/dbError";
import type { PortalLibraryRecipe } from "@/lib/portal/types";

// Knižnica receptov klienta (/portal/strava/recepty). Čítanie VÝHRADNE pod session klienta (RLS recipes_select_my_client:
// recepty jeho aktívneho trénera, ktoré sú zdieľané alebo v jeho zverejnenom jedálničku). Globálne recepty FitPilot
// (trainer_id null) sa vylučujú aj explicitne. Chyba / chýbajúca tabuľka = "notReady" (stránka ukáže neutrálnu hlášku).

const BASE_COLUMNS = "id, name, description, instructions, servings, prep_minutes, image_path, tags, meal_slots, ingredients";
// české texty (0095) — pred migráciou stĺpce neexistujú, vtedy sa načíta bez nich
const CS_COLUMNS = `${BASE_COLUMNS}, name_cs, description_cs, instructions_cs, tags_cs`;

// zdroj fotky (0096)
const CREDIT_COLUMNS = `${CS_COLUMNS}, image_credit`;

type Row = Omit<LibraryRecipeRow, "external_id" | "name_cs" | "description_cs" | "instructions_cs" | "tags_cs"> & {
  image_path: string | null;
  image_credit?: unknown;
  name_cs?: string | null;
  description_cs?: string | null;
  instructions_cs?: string | null;
  tags_cs?: string[] | null;
};

export type PortalRecipesResult = { status: "ok"; recipes: PortalLibraryRecipe[] } | { status: "notReady" | "error"; recipes: [] };

export async function getPortalRecipes(): Promise<PortalRecipesResult> {
  try {
    const supabase = await createClient();
    const locale = await getUserLocale();

    // pred migráciou 0095 české stĺpce a pred 0096 zdroj fotky chýbajú — select sa zopakuje bez nich
    let res: { data: unknown; error: { code?: string; message: string } | null } = { data: null, error: null };
    for (const cols of [CREDIT_COLUMNS, CS_COLUMNS, BASE_COLUMNS]) {
      res = await supabase.from("recipes").select(cols).not("trainer_id", "is", null).order("name");
      if (!res.error || !isMissingColumn(res.error)) break;
    }
    if (res.error) {
      if (isMissingRecipesTable(res.error)) return { status: "notReady", recipes: [] };
      console.error("getPortalRecipes:", res.error.message);
      return { status: "error", recipes: [] };
    }
    const rows = (res.data ?? []) as unknown as Row[];
    const urls = await signRecipeImages(rows.map((r) => r.image_path));
    const recipes = rows.map((r): PortalLibraryRecipe => {
      const ingredients = parseIngredients(r.ingredients);
      const texts = libraryTexts({ ...r, external_id: null, name_cs: r.name_cs ?? null, description_cs: r.description_cs ?? null, instructions_cs: r.instructions_cs ?? null, tags_cs: r.tags_cs ?? null }, locale);
      return {
        id: r.id,
        name: texts.name,
        servings: r.servings,
        prepMinutes: r.prep_minutes,
        description: texts.description,
        steps: texts.steps,
        ingredients: ingredients.map((i) => ({
          name: i.food_name,
          grams: i.grams,
          portionUnit: i.portion_unit ?? null,
          portionQty: i.portion_qty ?? null,
          portionBase: i.portion_base ?? null,
        })),
        imageUrl: r.image_path ? (urls.get(r.image_path) ?? null) : null,
        imageCredit: r.image_path && urls.has(r.image_path) ? parseImageCredit(r.image_credit) : null,
        tags: texts.tags,
        mealSlots: r.meal_slots ?? [],
        perServing: recipePerServing(ingredients, r.servings),
        rawIngredients: ingredients,
      };
    });
    return { status: "ok", recipes };
  } catch (err) {
    console.error("getPortalRecipes:", err instanceof Error ? err.message : err);
    return { status: "error", recipes: [] };
  }
}
