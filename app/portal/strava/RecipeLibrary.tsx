"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import type { PortalLibraryRecipe } from "@/lib/portal/types";
import { MEAL_SLOT_ORDER } from "@/lib/meals";
import { filterRecipes } from "@/lib/recipesPortal";
import { LibraryRecipeDialog } from "./LibraryRecipeDialog";
import s from "./recipeCard.module.css";

/**
 * Knižnica receptov klienta: hľadanie podľa názvu, filter podľa jedla dňa a zoznam kariet (fotka, názov, makrá
 * na porciu, čas prípravy). Ťuknutím sa otvorí karta receptu s počtom porcií a „Zjedol som“.
 */
export function RecipeLibrary({ recipes }: { recipes: PortalLibraryRecipe[] }) {
  const t = useTranslations("recipes.portal");
  const tSlot = useTranslations("labels.mealSlot");
  const [query, setQuery] = useState("");
  const [slot, setSlot] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  // jedlá dňa, ktoré aspoň jeden recept používa (prázdne filtre sa neukazujú)
  const slots = useMemo(() => MEAL_SLOT_ORDER.filter((sl) => recipes.some((r) => r.mealSlots.includes(sl))), [recipes]);
  const shown = useMemo(() => filterRecipes(recipes, query, slot), [recipes, query, slot]);
  const open = openId ? (recipes.find((r) => r.id === openId) ?? null) : null;

  if (recipes.length === 0) {
    return (
      <p className={s.libEmpty} data-testid="portal-recipes-empty">
        {t("empty")}
      </p>
    );
  }

  return (
    <section className={s.lib} aria-label={t("title")}>
      <input
        type="search"
        className={s.search}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("searchPlaceholder")}
        aria-label={t("searchLabel")}
        enterKeyHint="search"
        autoComplete="off"
      />
      {slots.length > 0 && (
        <div className={s.chips} role="group" aria-label={t("slotFilterAria")}>
          <button type="button" className={s.chip} aria-pressed={slot === null} onClick={() => setSlot(null)}>
            {t("allSlots")}
          </button>
          {slots.map((sl) => (
            <button key={sl} type="button" className={s.chip} aria-pressed={slot === sl} onClick={() => setSlot(slot === sl ? null : sl)}>
              {tSlot(sl)}
            </button>
          ))}
        </div>
      )}

      {shown.length === 0 ? (
        <p className={s.libEmpty}>{t("noMatch")}</p>
      ) : (
        <ul className={s.list}>
          {shown.map((r) => (
            <li key={r.id}>
              <button type="button" className={s.item} onClick={() => setOpenId(r.id)} aria-haspopup="dialog" aria-label={t("open", { name: r.name })}>
                {r.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- podpísaná URL z Supabase Storage (expiruje)
                  <img src={r.imageUrl} alt="" className={s.thumb} loading="lazy" decoding="async" />
                ) : (
                  <span className={s.thumbEmpty} aria-hidden="true">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
                      <path d="M4 11h16a8 8 0 0 1-16 0ZM8 7c0-1.5 1-1.5 1-3M12 7c0-1.5 1-1.5 1-3M16 7c0-1.5 1-1.5 1-3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                )}
                <span className={s.itemBody}>
                  <span className={s.itemName}>{r.name}</span>
                  <span className={s.itemMeta}>
                    {t("kcalPerServing", { kcal: r.perServing.kcal })}
                    {r.prepMinutes ? ` · ${t("prep", { n: r.prepMinutes })}` : ""}
                  </span>
                  <span className={s.itemMeta}>{t("macrosShort", { p: r.perServing.proteinG, c: r.perServing.carbsG, f: r.perServing.fatG })}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && <LibraryRecipeDialog recipe={open} onClose={() => setOpenId(null)} />}
    </section>
  );
}
