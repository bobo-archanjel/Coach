import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { createClient, getUser } from "@/lib/supabase/server";
import { loadTrainerRecipes } from "@/lib/recipesData";
import { AppLink as Link } from "@/app/components/AppLink";
import styles from "@/app/dashboard/dashboard.module.css";
import r from "./recepty.module.css";
import { RecipesSubnav } from "./RecipesSubnav";
import { RecipesGate } from "./RecipesLocked";
import { RecipeList } from "./RecipeList";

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
        {status === "notReady" ? (
          <p className={r.notice} role="status">
            {t("notReady")}
          </p>
        ) : status === "error" ? (
          <p className={r.notice} role="alert">
            {t("loadError")}
          </p>
        ) : (
          <>
            <p style={{ margin: "0 0 16px" }}>
              <Link href="/dashboard/jedalnicky/recepty/new" className="btn btn-primary btn-sm" data-tour="recipe-new">
                {t("list.newRecipe")}
              </Link>
            </p>
            <RecipeList recipes={cards} />
          </>
        )}
      </RecipesGate>
    </>
  );
}
