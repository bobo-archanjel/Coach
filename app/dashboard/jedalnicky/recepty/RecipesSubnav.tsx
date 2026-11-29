import { getTranslations } from "next-intl/server";
import { AppLink as Link } from "@/app/components/AppLink";
import styles from "./recepty.module.css";

/** Prepínač „Jedálničky | Recepty“ nad obsahom sekcie Jedálničky (odkazy, nie klientske záložky). */
export async function RecipesSubnav({ active }: { active: "plans" | "recipes" }) {
  const t = await getTranslations("recipes");
  return (
    <nav className={styles.subnav} aria-label={t("tabsAria")} data-tour="meal-subnav">
      <Link href="/dashboard/jedalnicky" className={`${styles.subnavLink} ${active === "plans" ? styles.subnavActive : ""}`} aria-current={active === "plans" ? "page" : undefined}>
        {t("tabPlans")}
      </Link>
      <Link href="/dashboard/jedalnicky/recepty" className={`${styles.subnavLink} ${active === "recipes" ? styles.subnavActive : ""}`} aria-current={active === "recipes" ? "page" : undefined}>
        {t("tabRecipes")}
      </Link>
    </nav>
  );
}
