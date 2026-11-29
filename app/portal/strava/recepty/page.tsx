import { getTranslations } from "next-intl/server";
import { getPortalRecipes } from "@/lib/portal/recipes";
import { RecipeLibrary } from "@/app/portal/strava/RecipeLibrary";
import { RetryButton } from "@/app/portal/RetryButton";
import { AlertIcon, Notice } from "../../Notice";

/* /portal/strava/recepty — recepty trénera, ktoré klient smie čítať (zdieľané alebo z jeho jedálnička). */

export default async function StravaRecipesPage() {
  const [result, t, tp] = await Promise.all([getPortalRecipes(), getTranslations("recipes.portal"), getTranslations("portal")]);

  if (result.status === "error") {
    return (
      <Notice icon={<AlertIcon />} title={t("loadFailed")} tone="alert" action={<RetryButton />}>
        {tp("retryLater")}
      </Notice>
    );
  }
  if (result.status === "notReady") {
    return (
      <Notice icon={<AlertIcon />} title={t("title")}>
        {t("notReady")}
      </Notice>
    );
  }
  return <RecipeLibrary recipes={result.recipes} />;
}
