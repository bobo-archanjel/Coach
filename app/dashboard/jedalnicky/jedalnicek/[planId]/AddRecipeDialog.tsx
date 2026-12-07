"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { BuilderDialog } from "@/app/components/BuilderDialog";
import { AppLink as Link } from "@/app/components/AppLink";
import d from "@/app/components/builderDialog.module.css";
import r from "../../recepty/recepty.module.css";
import { MEAL_SLOT_ORDER, scaleFoodMacros, type MealSlot } from "@/lib/meals";
import { MAX_PORTION_GRAMS } from "@/lib/portions";
import { RECIPE_MAX_PLAN_SERVINGS } from "@/lib/recipes";
import type { RecipeCardData } from "@/lib/recipesData";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * „Pridať recept“ do dňa jedálnička: výber receptu (hľadanie), jedlo dňa a počet porcií po 0,5. Do konceptu ide
 * JEDNA položka (builder ju po uložení znovu prepočíta server z DB) — tu len živý náhľad makier.
 */
export function AddRecipeDialog({
  recipes,
  initialSlot,
  onAdd,
  onClose,
}: {
  recipes: RecipeCardData[];
  initialSlot?: MealSlot;
  onAdd: (recipe: RecipeCardData, slot: MealSlot, servings: number) => void;
  onClose: () => void;
}) {
  const t = useTranslations("recipes.builder");
  const tl = useTranslations("labels");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<RecipeCardData | null>(null);
  const [slot, setSlot] = useState<MealSlot>(initialSlot ?? "obed");
  const [servings, setServings] = useState(1);

  const shown = useMemo(() => {
    const q = norm(query.trim());
    return q ? recipes.filter((rc) => norm(rc.name).includes(q)) : recipes;
  }, [recipes, query]);

  const choose = (rc: RecipeCardData) => {
    setPicked(rc);
    // predvyber prvé jedlo dňa, ktoré má recept uvedené (inak ostane „Obed“)
    if (!initialSlot) {
      const first = MEAL_SLOT_ORDER.find((s) => rc.mealSlots.includes(s));
      if (first) setSlot(first);
    }
    setServings(1);
  };

  const grams = picked ? Math.round(picked.perServing.grams * servings * 10) / 10 : 0;
  const tooHeavy = grams > MAX_PORTION_GRAMS;
  // rovnako ako uložená položka (makrá na 100 g × gramáž, zaokrúhlené raz na konci) — inak by dialóg ukázal o 1 kcal viac
  const kcal = picked ? scaleFoodMacros(picked.per100g, grams).kcal : 0;

  return (
    <BuilderDialog title={t("title")} closeLabel={t("close")} onClose={onClose}>
      {!picked ? (
        <div className={d.form}>
          {recipes.length === 0 ? (
            <p className={r.hint}>
              {t("empty")}{" "}
              <Link href="/dashboard/jedalnicky/recepty/new" className={r.linkBtn}>
                {t("emptyLink")}
              </Link>
            </p>
          ) : (
            <>
              <input
                type="search"
                className={r.search}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("searchPlaceholder")}
                aria-label={t("searchPlaceholder")}
                autoFocus
              />
              {shown.length === 0 ? (
                <p className={r.hint}>{t("noResults")}</p>
              ) : (
                <ul className={r.pickList}>
                  {shown.map((rc) => (
                    <li key={rc.id}>
                      <button type="button" className={r.pickItem} onClick={() => choose(rc)}>
                        {rc.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element -- podpísaná URL z Supabase Storage
                          <img src={rc.imageUrl} alt="" className={r.pickThumb} loading="lazy" />
                        ) : (
                          <span className={r.pickThumb} aria-hidden="true" />
                        )}
                        <span className={r.pickBody}>
                          <span className={r.pickName}>{rc.name}</span>
                          <span className={r.pickMeta}>
                            {t("perServing", { kcal: rc.perServing.kcal })} · {rc.perServing.proteinG} g B · {rc.perServing.carbsG} g S · {rc.perServing.fatG} g T
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      ) : (
        <form
          className={d.form}
          onSubmit={(e) => {
            e.preventDefault();
            if (!tooHeavy) {
              onAdd(picked, slot, servings);
              onClose();
            }
          }}
        >
          <div className={r.pickItem} aria-live="polite">
            {picked.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- podpísaná URL z Supabase Storage
              <img src={picked.imageUrl} alt="" className={r.pickThumb} />
            ) : (
              <span className={r.pickThumb} aria-hidden="true" />
            )}
            <span className={r.pickBody}>
              <span className={r.pickName}>{picked.name}</span>
              <span className={r.pickMeta}>
                {t("perServing", { kcal: picked.perServing.kcal })} · {t("total", { kcal, grams })}
              </span>
            </span>
          </div>
          <div className={d.field}>
            <label htmlFor="recipe-slot" className={d.label}>
              {t("slot")}
            </label>
            <select id="recipe-slot" className={r.select} value={slot} onChange={(e) => setSlot(e.target.value as MealSlot)}>
              {MEAL_SLOT_ORDER.map((s) => (
                <option key={s} value={s}>
                  {tl(`mealSlot.${s}`)}
                </option>
              ))}
            </select>
          </div>
          <div className={d.field}>
            <span className={d.label}>{t("servings")}</span>
            <div className={r.stepper}>
              <button type="button" className={r.stepperBtn} aria-label={t("servingsMinus")} disabled={servings <= 0.5} onClick={() => setServings((s) => Math.max(0.5, s - 0.5))}>
                −
              </button>
              <span className={r.stepperValue} data-testid="recipe-servings">
                {servings}
              </span>
              <button type="button" className={r.stepperBtn} aria-label={t("servingsPlus")} disabled={servings >= RECIPE_MAX_PLAN_SERVINGS} onClick={() => setServings((s) => Math.min(RECIPE_MAX_PLAN_SERVINGS, s + 0.5))}>
                +
              </button>
            </div>
          </div>
          {tooHeavy && (
            <p className={d.error} role="alert">
              {t("tooMany")}
            </p>
          )}
          <div className={d.actions}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked(null)}>
              {t("back")}
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={tooHeavy}>
              {t("add")}
            </button>
          </div>
        </form>
      )}
    </BuilderDialog>
  );
}
