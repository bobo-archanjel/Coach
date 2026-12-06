import { BackHead } from "@/app/components/Back";
import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { SwipeBack } from "@/app/components/SwipeBack";
import { createClient, getUser } from "@/lib/supabase/server";
import { getUserLocale } from "@/lib/i18n/server";
import { loadTrainerFoodOptions, loadTrainerRecipe } from "@/lib/recipesData";
import { splitSteps } from "@/lib/recipes";
import styles from "@/app/dashboard/dashboard.module.css";
import r from "../recepty.module.css";
import { RecipesGate } from "../RecipesLocked";
import { RecipeEditor, type RecipeEditorInitial } from "../RecipeEditor";

/** Editor receptu: /dashboard/jedalnicky/recepty/new (nový) alebo /<id> (úprava). */
export default async function RecipeEditorPage({ params }: { params: Promise<{ recipeId: string }> }) {
  const { recipeId } = await params;
  const t = await getTranslations("recipes");
  const supabase = await createClient();
  const {
    data: { user },
  } = await getUser();
  if (!user) redirect("/prihlasenie");

  const isNew = recipeId === "new";
  const locale = await getUserLocale();
  const [foods, loaded] = await Promise.all([
    loadTrainerFoodOptions(supabase, locale),
    isNew ? Promise.resolve(null) : loadTrainerRecipe(supabase, user.id, recipeId),
  ]);

  if (loaded?.status === "missing") notFound();

  let initial: RecipeEditorInitial = {
    id: null,
    name: "",
    description: "",
    steps: [],
    servings: 1,
    prepMinutes: null,
    mealSlots: [],
    tags: [],
    visibleToClients: false,
    ingredients: [],
    imageUrl: null,
    sourceUrl: null,
  };
  if (loaded?.row) {
    const row = loaded.row;
    initial = {
      id: row.id,
      name: row.name,
      description: row.description ?? "",
      steps: splitSteps(row.instructions),
      servings: row.servings,
      prepMinutes: row.prep_minutes,
      mealSlots: row.meal_slots ?? [],
      tags: row.tags ?? [],
      visibleToClients: row.visible_to_clients,
      ingredients: loaded.ingredients,
      imageUrl: loaded.imageUrl,
      imageCredit: loaded.imageCredit,
      sourceUrl: row.source_url ?? null,
    };
  }

  return (
    // späť na zoznam receptov: šípka pri nadpise, na mobile aj potiahnutím zľava doprava
    <SwipeBack href="/dashboard/jedalnicky/recepty">
      <BackHead href="/dashboard/jedalnicky/recepty">
        <div className={styles.pageHead}>
          <h1>{isNew ? t("editor.newTitle") : initial.name || t("title")}</h1>
        </div>
      </BackHead>
      <RecipesGate>
        {loaded?.status === "notReady" ? (
          <p className={r.notice} role="status">
            {t("notReady")}
          </p>
        ) : loaded?.status === "error" ? (
          <p className={r.notice} role="alert">
            {t("loadError")}
          </p>
        ) : (
          <RecipeEditor key={initial.id ?? "new"} initial={initial} foods={foods} />
        )}
      </RecipesGate>
    </SwipeBack>
  );
}
