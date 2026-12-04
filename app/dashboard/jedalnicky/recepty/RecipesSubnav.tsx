import type { ReactNode } from "react";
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

/**
 * Prepínač „Moje recepty | Knižnica FitPilot“ v sekcii Recepty (odkazy). `actions` (Nový recept, Importovať) sú na
 * desktope v tom istom rade vpravo, na mobile pod prepínačom.
 */
export async function RecipesSegment({ active, actions }: { active: "mine" | "library"; actions?: ReactNode }) {
  const t = await getTranslations("recipes");
  return (
    <div className={styles.segmentBar}>
      <nav className={styles.segment} aria-label={t("segmentAria")} data-tour="recipe-segment">
        <Link href="/dashboard/jedalnicky/recepty" className={`${styles.segmentLink} ${active === "mine" ? styles.segmentActive : ""}`} aria-current={active === "mine" ? "page" : undefined}>
          {t("tabMine")}
        </Link>
        <Link
          href="/dashboard/jedalnicky/recepty/kniznica"
          className={`${styles.segmentLink} ${active === "library" ? styles.segmentActive : ""}`}
          aria-current={active === "library" ? "page" : undefined}
          data-testid="recipe-library-tab"
        >
          {t("tabLibrary")}
        </Link>
      </nav>
      {actions && <div className={styles.headActions}>{actions}</div>}
    </div>
  );
}
