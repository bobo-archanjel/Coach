import { notFound } from "next/navigation";
import { requireTrainer } from "../../../../_data-ostatne/auth";
import { getUserLocale } from "@/lib/i18n/server";
import { loadLibraryRecipe } from "@/lib/recipesData";
import { libraryTexts } from "@/lib/recipeLibrary";
import { isOstatnePreview } from "../../../../_i18n-ostatne-server";
import { PREVIEW_CREDIT, PREVIEW_INGREDIENTS, PREVIEW_LIBRARY, PREVIEW_STEPS } from "../../../../_preview/jedalnicky";
import { LibraryRecipeDetail, type LibraryRecipeViewData } from "../../../../_ui-ostatne/RecipeViews";
import { Scope } from "../../../../_ui-ostatne/Scope";

/** Náhľad receptu z knižnice FitPilot (len na čítanie) s tlačidlom „Pridať k mojim“. */
export default async function LibraryRecipePage({ params, searchParams }: { params: Promise<{ libraryId: string }>; searchParams: Promise<{ preview?: string }> }) {
  const { libraryId } = await params;
  const preview = isOstatnePreview(await searchParams);
  let recipe: LibraryRecipeViewData | null = null;
  let copied: string | null = null;
  let status: "ok" | "notReady" | "error" = "ok";
  if (preview) {
    const c = PREVIEW_LIBRARY[0];
    recipe = { id: c.id, name: c.name, description: "Sýty raňajkový toast s krémovým banánom a vajcom — hotový za desať minút a nasýti na celé dopoludnie.", steps: PREVIEW_STEPS, tags: c.tags, servings: 1, prepMinutes: c.prepMinutes, mealSlots: c.mealSlots, ingredients: PREVIEW_INGREDIENTS, imageUrl: c.imageUrl, imageCredit: PREVIEW_CREDIT };
  } else {
    const { supabase, user } = await requireTrainer();
    const locale = await getUserLocale();
    const loaded = await loadLibraryRecipe(supabase, user.id, libraryId, locale);
    if (loaded.status === "missing") notFound();
    if (loaded.status === "ok") {
      recipe = { id: loaded.row.id, ...libraryTexts(loaded.row, locale), servings: loaded.row.servings, prepMinutes: loaded.row.prep_minutes, mealSlots: loaded.row.meal_slots ?? [], ingredients: loaded.ingredients, imageUrl: loaded.imageUrl, imageCredit: loaded.imageCredit };
      copied = loaded.copiedRecipeId;
    } else status = loaded.status;
  }
  return (
    <Scope preview={preview}>
      <LibraryRecipeDetail recipe={recipe} copiedRecipeId={copied} status={status} />
    </Scope>
  );
}
