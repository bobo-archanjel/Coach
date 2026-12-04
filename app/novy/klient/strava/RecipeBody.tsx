"use client";

import type { PortalRecipe } from "@/lib/portal/types";
import { Badge, GlassBadge } from "../../ui";
import { useIntlLocale, useK } from "../i18n";
import s from "./strava.module.css";
import k from "../_ui/kui.module.css";

/** Obsah okna receptu: fotka, čas, suroviny, postup. */
export function RecipeBody({ recipe }: { recipe: PortalRecipe }) {
  const t = useK();
  const locale = useIntlLocale();
  return (
    <div>
      {recipe.imageUrl ? (
        <div className={s.recipeHero}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={s.recipeImg} src={recipe.imageUrl} alt="" />
          <div className={s.recipeBadges}>
            <GlassBadge>{t("food.servings", { count: recipe.servings })}</GlassBadge>
            {recipe.prepMinutes != null && <GlassBadge>{t("food.prep", { min: recipe.prepMinutes })}</GlassBadge>}
          </div>
        </div>
      ) : (
        <div className={k.inline}>
          <Badge>{t("food.servings", { count: recipe.servings })}</Badge>
          {recipe.prepMinutes != null && <Badge>{t("food.prep", { min: recipe.prepMinutes })}</Badge>}
        </div>
      )}
      {recipe.description && <p className={k.muted} style={{ marginTop: 10 }}>{recipe.description}</p>}
      {recipe.ingredients.length > 0 && (
        <>
          <h3 style={{ fontSize: 15, fontWeight: 500, marginTop: 16 }}>{t("food.ingredients")}</h3>
          <ul style={{ margin: "8px 0 0", padding: 0, listStyle: "none", fontSize: 15 }}>
            {recipe.ingredients.map((i, idx) => (
              <li key={idx} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "6px 0", borderTop: idx ? "1px solid var(--line)" : 0 }}>
                <span>{i.name}</span>
                <span className={k.muted}>{i.grams.toLocaleString(locale, { maximumFractionDigits: 0 })} g</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {recipe.steps.length > 0 && (
        <>
          <h3 style={{ fontSize: 15, fontWeight: 500, marginTop: 16 }}>{t("food.steps")}</h3>
          <ol className={s.steps}>
            {recipe.steps.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
