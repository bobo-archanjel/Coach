"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AppLink as Link } from "@/app/components/AppLink";
import { RecipeImageCredit } from "@/app/components/RecipeImageCredit";
import type { ImageCredit } from "@/lib/recipeImages";
import { usePortionLabel } from "@/app/components/food/usePortionLabel";
import { MacroChips } from "../../../jedalnicek/[planId]/MacroChips";
import { MEAL_SLOT_ORDER } from "@/lib/meals";
import { recipePerServing, recipeTotals, type RecipeIngredient } from "@/lib/recipes";
import { copyLibraryRecipeAction } from "../../actions";
import r from "../../recepty.module.css";

export interface LibraryRecipeViewData {
  id: string;
  name: string;
  description: string | null;
  steps: string[];
  tags: string[];
  servings: number;
  prepMinutes: number | null;
  mealSlots: string[];
  ingredients: RecipeIngredient[];
  /** fotka knižnice (statický súbor) a jej zdroj — migrácia 0096 */
  imageUrl?: string | null;
  imageCredit?: ImageCredit | null;
}

/** Náhľad receptu z knižnice FitPilot (suroviny, postup, makrá na porciu) a „Pridať k mojim“ → editor kópie. */
export function LibraryRecipeView({ recipe, copiedRecipeId }: { recipe: LibraryRecipeViewData; copiedRecipeId: string | null }) {
  const t = useTranslations("recipes.library");
  const tl = useTranslations("labels");
  const router = useRouter();
  const portionLabel = usePortionLabel();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const perServing = recipePerServing(recipe.ingredients, recipe.servings);
  const total = recipeTotals(recipe.ingredients);
  const slots = MEAL_SLOT_ORDER.filter((s) => recipe.mealSlots.includes(s));

  const add = () => {
    setError(null);
    startTransition(async () => {
      const res = await copyLibraryRecipeAction(recipe.id);
      if (res.error || !res.recipeId) {
        setError(res.error);
        return;
      }
      router.push(`/dashboard/jedalnicky/recepty/${res.recipeId}`);
    });
  };

  return (
    <div className={r.libDetail} data-testid="library-recipe">
      <span className={r.libBadge}>{t("badge")}</span>
      {recipe.imageUrl && (
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element -- statický súbor z public/recipes/library */}
          <img src={recipe.imageUrl} alt="" className={r.libPhoto} data-testid="library-recipe-photo" />
          <RecipeImageCredit credit={recipe.imageCredit} />
        </div>
      )}
      {recipe.description && <p className={r.libDesc}>{recipe.description}</p>}
      <p className={r.cardMeta}>
        {t("servingsLine", { count: recipe.servings })}
        {recipe.prepMinutes ? ` · ${t("prep", { n: recipe.prepMinutes })}` : ""}
        {slots.length > 0 ? ` · ${slots.map((s) => tl(`mealSlot.${s}`)).join(", ")}` : ""}
      </p>
      {recipe.tags.length > 0 && <p className={r.cardMeta}>{recipe.tags.join(" · ")}</p>}

      <div className={r.live} aria-live="polite">
        <strong>{t("perServing")}</strong>
        <span className={r.liveKcal}>{perServing.kcal} kcal</span>
        <MacroChips proteinG={perServing.proteinG} carbsG={perServing.carbsG} fatG={perServing.fatG} size="lg" />
        <span className={r.liveTotal}>
          {total.kcal} kcal · {total.grams} g
        </span>
      </div>

      <section className={r.section}>
        <h3>{t("ingredients")}</h3>
        <ul className={r.libIngList}>
          {recipe.ingredients.map((i) => (
            <li key={i.entry_id} className={r.libIng}>
              <span>{i.food_name}</span>
              <span className={r.libIngQty}>{portionLabel({ grams: i.grams, unit: i.portion_unit, qty: i.portion_qty, base: i.portion_base })}</span>
            </li>
          ))}
        </ul>
      </section>

      {recipe.steps.length > 0 && (
        <section className={r.section}>
          <h3>{t("steps")}</h3>
          <ol className={r.libSteps}>
            {recipe.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </section>
      )}

      <div className={r.libFooter}>
        {error && (
          <p className={r.formError} role="alert">
            {error}
          </p>
        )}
        {copiedRecipeId ? (
          <>
            <p className={r.hint} data-testid="library-already">
              {t("alreadyHave")}
            </p>
            <Link href={`/dashboard/jedalnicky/recepty/${copiedRecipeId}`} className="btn btn-ghost">
              {t("openMine")}
            </Link>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-primary" onClick={add} disabled={pending} data-testid="library-add">
              {pending ? t("adding") : t("add")}
            </button>
            <p className={r.hint}>{t("addHint")}</p>
          </>
        )}
      </div>
    </div>
  );
}
