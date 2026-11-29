"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import s from "./recipeCard.module.css";

/**
 * Prepínač Jedálniček | Recepty nad obsahom /portal/strava. Pri otvorenom builderi jedálnička (?tvorba=1) sa
 * skryje — builder má vlastnú hlavičku a zatvára sa cez históriu.
 */
export function StravaSegment() {
  const t = useTranslations("recipes.portal");
  const pathname = usePathname();
  const params = useSearchParams();
  if (params.get("tvorba")) return null;
  const onRecipes = pathname.startsWith("/portal/strava/recepty");
  return (
    <nav className={s.seg} aria-label={t("segmentAria")}>
      <Link href="/portal/strava" className={s.segLink} aria-current={onRecipes ? undefined : "page"}>
        {t("segmentPlan")}
      </Link>
      <Link href="/portal/strava/recepty" className={s.segLink} aria-current={onRecipes ? "page" : undefined} data-testid="strava-recipes-tab">
        {t("segmentRecipes")}
      </Link>
    </nav>
  );
}
