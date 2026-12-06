import { BackHead } from "@/app/components/Back";
import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { SwipeBack } from "@/app/components/SwipeBack";
import { createClient, getUser } from "@/lib/supabase/server";
import { getUserLocale } from "@/lib/i18n/server";
import { loadLibraryRecipe } from "@/lib/recipesData";
import { libraryTexts } from "@/lib/recipeLibrary";
import styles from "@/app/dashboard/dashboard.module.css";
import r from "../../recepty.module.css";
import { RecipesGate } from "../../RecipesLocked";
import { LibraryRecipeView } from "./LibraryRecipeView";

/** Náhľad receptu z knižnice FitPilot (len na čítanie) s tlačidlom „Pridať k mojim“. */
export default async function LibraryRecipePage({ params }: { params: Promise<{ libraryId: string }> }) {
  const { libraryId } = await params;
  const t = await getTranslations("recipes");
  const supabase = await createClient();
  const {
    data: { user },
  } = await getUser();
  if (!user) redirect("/prihlasenie");
  const locale = await getUserLocale();

  const loaded = await loadLibraryRecipe(supabase, user.id, libraryId, locale);
  if (loaded.status === "missing") notFound();

  const ok = loaded.status === "ok" ? loaded : null;
  const title = ok ? libraryTexts(ok.row, locale).name : t("title");

  return (
    // späť do knižnice: šípka pri nadpise, na mobile aj potiahnutím zľava doprava
    <SwipeBack href="/dashboard/jedalnicky/recepty/kniznica">
      <BackHead href="/dashboard/jedalnicky/recepty/kniznica">
        <div className={styles.pageHead}>
          <h1>{title}</h1>
        </div>
      </BackHead>
      <RecipesGate>
        {!ok && loaded.status === "notReady" ? (
          <p className={r.notice} role="status">
            {t("library.notReady")}
          </p>
        ) : !ok ? (
          <p className={r.notice} role="alert">
            {t("loadError")}
          </p>
        ) : (
          <LibraryRecipeView
            recipe={{
              id: ok.row.id,
              ...libraryTexts(ok.row, locale),
              servings: ok.row.servings,
              prepMinutes: ok.row.prep_minutes,
              mealSlots: ok.row.meal_slots ?? [],
              ingredients: ok.ingredients,
              imageUrl: ok.imageUrl,
              imageCredit: ok.imageCredit,
            }}
            copiedRecipeId={ok.copiedRecipeId}
          />
        )}
      </RecipesGate>
    </SwipeBack>
  );
}
