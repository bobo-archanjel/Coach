import { notFound } from "next/navigation";
import type { PortalFoodOption } from "@/lib/portal/types";
import { getTranslations } from "next-intl/server";
import { requireTrainer } from "../../../_data-ostatne/auth";
import { getUserLocale } from "@/lib/i18n/server";
import { loadTrainerFoodOptions, loadTrainerRecipe } from "@/lib/recipesData";
import { splitSteps } from "@/lib/recipes";
import { isOstatnePreview } from "../../../_i18n-ostatne-server";
import { PREVIEW_CREDIT, PREVIEW_FOODS, PREVIEW_INGREDIENTS, PREVIEW_RECIPES, PREVIEW_STEPS } from "../../../_preview/jedalnicky";
import { RecipeEditor, type RecipeEditorInitial } from "../../../_ui-ostatne/RecipeEditor";
import { Scope } from "../../../_ui-ostatne/Scope";

/** Editor receptu: /recepty/new (nový, aj import `?import=1`) alebo /recepty/<id> (úprava). */
export default async function RecipeEditorPage({ params, searchParams }: { params: Promise<{ recipeId: string }>; searchParams: Promise<{ preview?: string }> }) {
  const { recipeId } = await params;
  const preview = isOstatnePreview(await searchParams);
  const t = await getTranslations("recipes");
  const isNew = recipeId === "new";
  let initial: RecipeEditorInitial = { id: null, name: "", description: "", steps: [], servings: 1, prepMinutes: null, mealSlots: [], tags: [], visibleToClients: false, ingredients: [], imageUrl: null, sourceUrl: null };
  let foods: PortalFoodOption[] = PREVIEW_FOODS.map((f) => ({ foodId: f.id, name: f.name, kcal100g: f.kcal_100g, protein100g: f.protein_100g, carbs100g: f.carbs_100g, fat100g: f.fat_100g, source: f.source }));

  if (preview) {
    if (!isNew) {
      const c = PREVIEW_RECIPES[0];
      initial = { id: c.id, name: c.name, description: "Sýty raňajkový toast s banánom a vajcom.", steps: PREVIEW_STEPS, servings: 1, prepMinutes: c.prepMinutes, mealSlots: c.mealSlots, tags: c.tags, visibleToClients: true, ingredients: PREVIEW_INGREDIENTS, imageUrl: c.imageUrl, imageCredit: PREVIEW_CREDIT, sourceUrl: null };
    }
  } else {
    const { supabase, user } = await requireTrainer();
    const [f, loaded] = await Promise.all([loadTrainerFoodOptions(supabase, await getUserLocale()), isNew ? Promise.resolve(null) : loadTrainerRecipe(supabase, user.id, recipeId)]);
    foods = f;
    if (loaded?.status === "missing") notFound();
    if (loaded?.row) {
      const row = loaded.row;
      initial = { id: row.id, name: row.name, description: row.description ?? "", steps: splitSteps(row.instructions), servings: row.servings, prepMinutes: row.prep_minutes, mealSlots: row.meal_slots ?? [], tags: row.tags ?? [], visibleToClients: row.visible_to_clients, ingredients: loaded.ingredients, imageUrl: loaded.imageUrl, imageCredit: loaded.imageCredit, sourceUrl: row.source_url ?? null };
    }
  }
  return (
    <Scope preview={preview}>
      <RecipeEditor key={initial.id ?? "new"} initial={initial} foods={foods} title={isNew ? t("editor.newTitle") : initial.name || t("title")} />
    </Scope>
  );
}
