import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { createClient, getUser } from "@/lib/supabase/server";
import { loadTrainerRecipes } from "@/lib/recipesData";
import { AppLink as Link } from "@/app/components/AppLink";
import styles from "@/app/dashboard/dashboard.module.css";
import r from "./recepty.module.css";
import { RecipesSegment, RecipesSubnav } from "./RecipesSubnav";
import { ImportRecipeButton } from "./ImportRecipeDialog";
import { RecipesGate } from "./RecipesLocked";
import { RecipeList } from "./RecipeList";

// import receptu (server action volaná z tejto stránky) čaká na stiahnutie stránky a AI s hľadaním potravín
export const maxDuration = 120;

/** Knižnica receptov trénera (tarifa Pro a Business). Pred migráciou 0094 ukáže hlášku, nespadne. */
export default async function RecipesPage() {
  const t = await getTranslations("recipes");
  const supabase = await createClient();
  const {
    data: { user },
  } = await getUser();
  if (!user) redirect("/prihlasenie");

  const { status, cards } = await loadTrainerRecipes(supabase, user.id);

  return (
    <>
      <div className={styles.pageHead}>
        <h1>{t("title")}</h1>
        <p>{t("subtitle")}</p>
      </div>
      <RecipesSubnav active="recipes" />
      <RecipesGate>
        <RecipesSegment
          active="mine"
          actions={
            status === "notReady" || status === "error" ? null : (
              <>
                <Link href="/dashboard/jedalnicky/recepty/new" className="btn btn-primary btn-sm" data-tour="recipe-new">
                  {t("list.newRecipe")}
                </Link>
                <ImportRecipeButton />
              </>
            )
          }
        />
        {status === "notReady" ? (
          <p className={r.notice} role="status">
            {t("notReady")}
          </p>
        ) : status === "error" ? (
          <p className={r.notice} role="alert">
            {t("loadError")}
          </p>
        ) : (
          <RecipeList recipes={cards} />
        )}
      </RecipesGate>
    </>
  );
}
