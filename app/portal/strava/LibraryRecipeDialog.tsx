"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { BuilderDialog } from "@/app/components/BuilderDialog";
import { RecipeImageCredit } from "@/app/components/RecipeImageCredit";
import { AppLink as Link } from "@/app/components/AppLink";
import { usePortionLabel } from "@/app/components/food/usePortionLabel";
import { addFoodLogAction } from "@/app/portal/actions";
import { MEAL_SLOT_ORDER, type MealSlot } from "@/lib/meals";
import type { PortalLibraryRecipe } from "@/lib/portal/types";
import {
  PORTAL_SERVINGS_MAX,
  PORTAL_SERVINGS_MIN,
  defaultSlot,
  diaryLogFields,
  macrosForServings,
  servingsFactor,
  stepServings,
} from "@/lib/recipesPortal";
import s from "./recipeCard.module.css";

/**
 * Karta receptu z knižnice klienta: fotka, počet porcií (po 0,5; prepočíta suroviny aj makrá), postup a „Zjedol som“
 * s výberom jedla dňa. Zápis = JEDEN riadok food_logs cez addFoodLogAction (bez food_id, názov receptu, makrá na 100 g
 * z surovín, portion_unit = serving) — rovnako ako karta receptu v jedálničku. Je to vlastný denník klienta, akcia
 * makrá z formulára už pre voľné potraviny overuje (rozsahy), takže sa nepridáva žiadna nová dôvera.
 */
export function LibraryRecipeDialog({ recipe, onClose }: { recipe: PortalLibraryRecipe; onClose: () => void }) {
  const t = useTranslations("recipes.card");
  const tc = useTranslations("recipes.portal.card");
  const tSlot = useTranslations("labels.mealSlot");
  const portionLabel = usePortionLabel();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [servings, setServings] = useState(1);
  // predvolené jedlo: podľa aktuálnej hodiny klienta, inak prvé jedlo receptu
  const [slot, setSlot] = useState<MealSlot>(() => defaultSlot(new Date().getHours(), recipe.mealSlots));

  const factor = servingsFactor(recipe.servings, servings);
  const macros = macrosForServings(recipe.perServing, servings);
  const fields = diaryLogFields(recipe.rawIngredients, recipe.servings, servings);

  const log = () => {
    if (!fields) return;
    setError(null);
    const fd = new FormData();
    fd.set("meal_slot", slot);
    fd.set("food_id", "");
    fd.set("food_name", recipe.name);
    fd.set("grams", String(fields.grams));
    fd.set("portion_unit", "serving");
    fd.set("portion_qty", String(fields.portion_qty));
    fd.set("portion_base", "g");
    fd.set("kcal_100g", String(fields.kcal_100g));
    fd.set("protein_100g", String(fields.protein_100g));
    fd.set("carbs_100g", String(fields.carbs_100g));
    fd.set("fat_100g", String(fields.fat_100g));
    startTransition(async () => {
      const res = await addFoodLogAction({ error: null }, fd);
      if (res.error) setError(res.error);
      else setDone(true);
    });
  };

  return (
    <BuilderDialog title={recipe.name} closeLabel={t("close")} onClose={onClose} wide>
      <div className={s.card} data-testid="library-recipe-card">
        {recipe.imageUrl && (
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element -- podpísaná URL z Supabase Storage (expiruje) alebo statický súbor */}
            <img src={recipe.imageUrl} alt={t("photoAlt")} className={s.photo} />
            <RecipeImageCredit credit={recipe.imageCredit} />
          </div>
        )}
        <div className={s.meta}>
          {recipe.prepMinutes ? <span className={s.pill}>{t("prep", { n: recipe.prepMinutes })}</span> : null}
          {recipe.tags.map((tag) => (
            <span key={tag} className={s.pill}>
              {tag}
            </span>
          ))}
        </div>
        {recipe.description && <p className={s.desc}>{recipe.description}</p>}

        <div className={s.stepper} role="group" aria-label={tc("servings")}>
          <span className={s.h} style={{ margin: 0 }}>
            {tc("servings")}
          </span>
          <span className={s.stepBtns}>
            <button type="button" className={s.stepBtn} onClick={() => setServings(stepServings(servings, -1))} disabled={servings <= PORTAL_SERVINGS_MIN} aria-label={tc("servingsMinus")}>
              −
            </button>
            <span className={s.stepVal} aria-live="polite" data-testid="library-servings">
              {tc("servingsValue", { count: servings })}
            </span>
            <button type="button" className={s.stepBtn} onClick={() => setServings(stepServings(servings, 1))} disabled={servings >= PORTAL_SERVINGS_MAX} aria-label={tc("servingsPlus")}>
              +
            </button>
          </span>
        </div>

        <div>
          <h3 className={s.h}>{tc("macros")}</h3>
          <div className={s.macros}>
            <div className={s.macro}>
              <strong>{macros.kcal}</strong>
              <span>kcal</span>
            </div>
            <div className={s.macro}>
              <strong>{macros.proteinG} g</strong>
              <span>B</span>
            </div>
            <div className={s.macro}>
              <strong>{macros.carbsG} g</strong>
              <span>S</span>
            </div>
            <div className={s.macro}>
              <strong>{macros.fatG} g</strong>
              <span>T</span>
            </div>
          </div>
        </div>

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

        {fields && (
          <div className={s.actions}>
            {done ? (
              <>
                <span role="status">{t("ateDone")}</span>
                <Link href="/portal/dennik" className="btn btn-ghost btn-sm">
                  {t("diary")}
                </Link>
              </>
            ) : (
              <>
                <label className={s.field}>
                  {tc("mealSlot")}
                  <select className={s.slotSelect} value={slot} onChange={(e) => setSlot(e.target.value as MealSlot)}>
                    {MEAL_SLOT_ORDER.map((sl) => (
                      <option key={sl} value={sl}>
                        {tSlot(sl)}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="btn btn-primary" onClick={log} disabled={pending}>
                  {pending ? t("ating") : t("ate")}
                </button>
              </>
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
