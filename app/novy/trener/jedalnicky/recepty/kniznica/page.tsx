import { requireTrainer } from "../../../_data-ostatne/auth";
import { getUserLocale } from "@/lib/i18n/server";
import { loadLibraryRecipes } from "@/lib/recipesData";
import { isOstatnePreview } from "../../../_i18n-ostatne-server";
import { PREVIEW_LIBRARY } from "../../../_preview/jedalnicky";
import { RecipesHomeView } from "../../../_ui-ostatne/RecipeViews";
import { Scope } from "../../../_ui-ostatne/Scope";

/** Knižnica FitPilot: hotové recepty (trainer_id NULL) — tréner ich len číta a jedným klikom skopíruje. */
export default async function RecipeLibraryPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const preview = isOstatnePreview(await searchParams);
  let loaded: Awaited<ReturnType<typeof loadLibraryRecipes>>;
  if (preview) loaded = { status: "ok", cards: PREVIEW_LIBRARY };
  else {
    const { supabase, user } = await requireTrainer();
    loaded = await loadLibraryRecipes(supabase, user.id, await getUserLocale());
  }
  return (
    <Scope preview={preview}>
      <RecipesHomeView variant="library" recipes={loaded.cards} status={loaded.status} />
    </Scope>
  );
}
