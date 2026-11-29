"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { AppLink as Link } from "@/app/components/AppLink";
import { MacroChips } from "../jedalnicek/[planId]/MacroChips";
import { MEAL_SLOT_ORDER, type MealSlot } from "@/lib/meals";
import type { LibraryCardData, RecipeCardData } from "@/lib/recipesData";
import { ImportRecipeButton } from "./ImportRecipeDialog";
import r from "./recepty.module.css";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const PhotoIcon = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m4 17 5-5 4 4 3-3 4 4" />
  </svg>
);

/**
 * Zoznam receptov: hľadanie podľa názvu (bez diakritiky), filter podľa jedla dňa, karta s fotkou, kcal a B/S/T na porciu.
 * `variant="library"` = knižnica FitPilot (karty vedú na náhľad, „Už máš v receptoch“ pri skopírovaných).
 */
export function RecipeList({ recipes, variant = "own" }: { recipes: (RecipeCardData | LibraryCardData)[]; variant?: "own" | "library" }) {
  const t = useTranslations("recipes.list");
  const tLib = useTranslations("recipes.library");
  const tl = useTranslations("labels");
  const [query, setQuery] = useState("");
  const [slot, setSlot] = useState<MealSlot | null>(null);

  const shown = useMemo(() => {
    const q = norm(query.trim());
    return recipes.filter((rc) => (!slot || rc.mealSlots.includes(slot)) && (!q || norm(rc.name).includes(q) || rc.tags.some((tag) => norm(tag).includes(q))));
  }, [recipes, query, slot]);

  if (recipes.length === 0) {
    return (
      <div className={r.notice} data-testid="recipes-empty">
        <strong style={{ display: "block", color: "var(--paper)", marginBottom: 4 }}>{t("emptyTitle")}</strong>
        {t("emptyText")}
        {variant === "own" && (
          <div className={r.emptyActions}>
            <Link href="/dashboard/jedalnicky/recepty/kniznica" className="btn btn-primary btn-sm">
              {t("emptyLibrary")}
            </Link>
            <ImportRecipeButton />
            <Link href="/dashboard/jedalnicky/recepty/new" className="btn btn-ghost btn-sm">
              {t("emptyNew")}
            </Link>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={r.wrap}>
      <div className={r.toolbar}>
        <input
          type="search"
          className={r.search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={variant === "library" ? tLib("searchPlaceholder") : t("searchPlaceholder")}
          aria-label={variant === "library" ? tLib("searchLabel") : t("searchLabel")}
        />
        <div className={r.chips} role="group" aria-label={t("filterAria")}>
          <button type="button" className={`${r.chip} ${slot === null ? r.chipActive : ""}`} onClick={() => setSlot(null)} aria-pressed={slot === null}>
            {t("allSlots")}
          </button>
          {MEAL_SLOT_ORDER.map((s) => (
            <button key={s} type="button" className={`${r.chip} ${slot === s ? r.chipActive : ""}`} onClick={() => setSlot(slot === s ? null : s)} aria-pressed={slot === s}>
              {tl(`mealSlot.${s}`)}
            </button>
          ))}
        </div>
        <p className={r.count}>{t("count", { count: shown.length })}</p>
      </div>

      {shown.length === 0 ? (
        <p className={r.notice}>{t("noResults")}</p>
      ) : (
        <ul className={r.grid}>
          {shown.map((rc) => (
            <li key={rc.id}>
              <Link
                href={variant === "library" ? `/dashboard/jedalnicky/recepty/kniznica/${rc.id}` : `/dashboard/jedalnicky/recepty/${rc.id}`}
                className={r.card}
                data-testid={variant === "library" ? "library-card" : undefined}
              >
                {rc.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- podpísaná URL z Supabase Storage (expiruje), next/image ju nepotrebuje
                  <img src={rc.imageUrl} alt="" className={r.thumb} loading="lazy" />
                ) : (
                  <span className={`${r.thumb} ${r.thumbEmpty}`} role="img" aria-label={t("noPhoto")}>
                    <PhotoIcon />
                  </span>
                )}
                <span className={r.cardBody}>
                  <span className={r.cardName}>{rc.name}</span>
                  <span className={r.cardMeta}>
                    {t("perServing", { kcal: rc.perServing.kcal })} · {t("servings", { count: rc.servings })}
                    {rc.prepMinutes ? ` · ${t("minutes", { n: rc.prepMinutes })}` : ""}
                  </span>
                  <MacroChips proteinG={rc.perServing.proteinG} carbsG={rc.perServing.carbsG} fatG={rc.perServing.fatG} />
                  {variant === "own" && rc.visibleToClients && <span className={r.shared}>{t("shared")}</span>}
                  {variant === "library" && "copiedRecipeId" in rc && rc.copiedRecipeId && <span className={r.copied}>{tLib("alreadyHave")}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
