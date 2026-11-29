"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { BuilderDialog } from "@/app/components/BuilderDialog";
import { RecipeImageCredit } from "@/app/components/RecipeImageCredit";
import { AppLink as Link } from "@/app/components/AppLink";
import { usePortionLabel } from "@/app/components/food/usePortionLabel";
import { addFoodLogAction } from "@/app/portal/actions";
import type { PortalMealEntry, PortalRecipe } from "@/lib/portal/types";
import s from "./recipeCard.module.css";

/**
 * Karta receptu v jedálničku klienta: fotka, suroviny prepočítané na porcie v jedálničku, postup a makrá položky.
 * „Zjedol som“ zapíše položku do denníka cez rovnakú akciu ako Denník (jeden riadok food_logs bez food_id, makrá na
 * 100 g zo snapshotu položky). Keď recept klient už nevidí (tréner stratil tarifu / recept zmazal), ostane názov a makrá.
 */
export function RecipeCardDialog({
  entry,
  recipe,
  onClose,
}: {
  entry: PortalMealEntry;
  recipe: PortalRecipe | null;
  onClose: () => void;
}) {
  const t = useTranslations("recipes.card");
  const portionLabel = usePortionLabel();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const planned = entry.recipeServings ?? null;
  const factor = recipe && planned ? planned / recipe.servings : 1;

  const log = () => {
    if (!entry.macros100g || !entry.slot) return;
    setError(null);
    const fd = new FormData();
    fd.set("meal_slot", entry.slot);
    fd.set("food_id", "");
    fd.set("food_name", entry.name);
    fd.set("grams", String(entry.grams));
    if (planned) {
      fd.set("portion_unit", "serving");
      fd.set("portion_qty", String(planned));
      fd.set("portion_base", "g");
    }
    fd.set("kcal_100g", String(entry.macros100g.kcal));
    fd.set("protein_100g", String(entry.macros100g.protein));
    fd.set("carbs_100g", String(entry.macros100g.carbs));
    fd.set("fat_100g", String(entry.macros100g.fat));
    startTransition(async () => {
      const res = await addFoodLogAction({ error: null }, fd);
      if (res.error) setError(res.error);
      else setDone(true);
    });
  };

  return (
    <BuilderDialog title={entry.name} closeLabel={t("close")} onClose={onClose} wide>
      <div className={s.card} data-testid="recipe-card">
        {recipe?.imageUrl && (
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element -- podpísaná URL z Supabase Storage (expiruje) alebo statický súbor */}
            <img src={recipe.imageUrl} alt={t("photoAlt")} className={s.photo} />
            <RecipeImageCredit credit={recipe.imageCredit} />
          </div>
        )}
        <div className={s.meta}>
          {planned && <span className={s.pill}>{t("inPlan", { count: planned })}</span>}
          {recipe?.prepMinutes ? <span className={s.pill}>{t("prep", { n: recipe.prepMinutes })}</span> : null}
        </div>

        <div>
          <h3 className={s.h}>{t("macros")}</h3>
          <div className={s.macros}>
            <div className={s.macro}>
              <strong>{entry.kcal}</strong>
              <span>kcal</span>
            </div>
            <div className={s.macro}>
              <strong>{entry.proteinG} g</strong>
              <span>B</span>
            </div>
            <div className={s.macro}>
              <strong>{entry.carbsG} g</strong>
              <span>S</span>
            </div>
            <div className={s.macro}>
              <strong>{entry.fatG} g</strong>
              <span>T</span>
            </div>
          </div>
        </div>

        {recipe ? (
          <>
            {recipe.description && <p className={s.desc}>{recipe.description}</p>}
            {recipe.ingredients.length > 0 && (
              <div>
                <h3 className={s.h}>{t("ingredients")}</h3>
                <ul className={s.ingredients}>
                  {recipe.ingredients.map((ing, i) => {
                    const grams = Math.round(ing.grams * factor * 10) / 10;
                    const qty = ing.portionQty ? Math.round(ing.portionQty * factor * 100) / 100 : null;
                    return (
                      <li key={i}>
                        <span>{ing.name}</span>
                        <span>{portionLabel({ grams, unit: ing.portionUnit, qty, base: ing.portionBase })}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {recipe.steps.length > 0 && (
              <div>
                <h3 className={s.h}>{t("steps")}</h3>
                <ol className={s.steps}>
                  {recipe.steps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            )}
          </>
        ) : (
          <p className={s.note}>{t("unavailable")}</p>
        )}

        {entry.macros100g && entry.slot && (
          <div className={s.actions}>
            {done ? (
              <>
                <span role="status">{t("ateDone")}</span>
                <Link href="/portal/dennik" className="btn btn-ghost btn-sm">
                  {t("diary")}
                </Link>
              </>
            ) : (
              <button type="button" className="btn btn-primary" onClick={log} disabled={pending}>
                {pending ? t("ating") : t("ate")}
              </button>
            )}
          </div>
        )}
        {error && (
          <p className={s.err} role="alert">
            {error}
          </p>
        )}
      </div>
    </BuilderDialog>
  );
}
