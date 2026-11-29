import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { createClient, getUser } from "@/lib/supabase/server";
import { getUserLocale } from "@/lib/i18n/server";
import { loadLibraryRecipes } from "@/lib/recipesData";
import styles from "@/app/dashboard/dashboard.module.css";
import r from "../recepty.module.css";
import { RecipesSegment, RecipesSubnav } from "../RecipesSubnav";
import { RecipesGate } from "../RecipesLocked";
import { RecipeList } from "../RecipeList";

/**
 * Knižnica FitPilot: hotové recepty (migrácia 0095, riadky recipes s trainer_id NULL). Tréner ich len číta a jedným
 * klikom skopíruje medzi vlastné recepty. Pred migráciou / seedom ukáže hlášku „pripravujeme“, nespadne.
 */
export default async function RecipeLibraryPage() {
  const t = await getTranslations("recipes");
  const supabase = await createClient();
  const {
    data: { user },
  } = await getUser();
  if (!user) redirect("/prihlasenie");
  const locale = await getUserLocale();

  const { status, cards } = await loadLibraryRecipes(supabase, user.id, locale);

  return (
    <>
      <div className={styles.pageHead}>
        <h1>{t("title")}</h1>
        <p>{t("library.subtitle")}</p>
      </div>
      <RecipesSubnav active="recipes" />
      <RecipesGate>
        <RecipesSegment active="library" />
        {status === "notReady" ? (
          <p className={r.notice} role="status" data-testid="library-not-ready">
            {t("library.notReady")}
          </p>
        ) : status === "error" ? (
          <p className={r.notice} role="alert">
            {t("loadError")}
          </p>
        ) : (
          <RecipeList recipes={cards} variant="library" />
        )}
      </RecipesGate>
    </>
  );
}
