import { requireTrainer } from "../../_data-ostatne/auth";
import { loadTrainerRecipes } from "@/lib/recipesData";
import { isOstatnePreview } from "../../_i18n-ostatne-server";
import { PREVIEW_RECIPES } from "../../_preview/jedalnicky";
import { RecipesHomeView } from "../../_ui-ostatne/RecipeViews";
import { Scope } from "../../_ui-ostatne/Scope";

// import receptu (server action volaná z tejto stránky) čaká na stiahnutie stránky a AI
export const maxDuration = 120;

/** Moje recepty (Pro a Business). Pred migráciou 0094 ukáže hlášku, nespadne. */
export default async function RecipesPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const preview = isOstatnePreview(await searchParams);
  let loaded: Awaited<ReturnType<typeof loadTrainerRecipes>>;
  if (preview) loaded = { status: "ok", cards: PREVIEW_RECIPES };
  else {
    const { supabase, user } = await requireTrainer();
    loaded = await loadTrainerRecipes(supabase, user.id);
  }
  return (
    <Scope preview={preview}>
      <RecipesHomeView variant="own" recipes={loaded.cards} status={loaded.status} />
    </Scope>
  );
}
