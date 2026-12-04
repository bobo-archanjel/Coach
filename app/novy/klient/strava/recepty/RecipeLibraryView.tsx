"use client";

import { useState } from "react";
import type { PortalLibraryRecipe } from "@/lib/portal/types";
import { Badge, EmptyState, Sheet } from "../../../ui";
import { useK } from "../../i18n";
import { RecipeBody } from "../RecipeBody";
import s from "../strava.module.css";
import k from "../../_ui/kui.module.css";

export function RecipeLibraryView({ recipes }: { recipes: PortalLibraryRecipe[] }) {
  const t = useK();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<PortalLibraryRecipe | null>(null);
  const query = q.trim().toLowerCase();
  const list = recipes.filter((r) => !query || r.name.toLowerCase().includes(query) || r.tags.some((x) => x.toLowerCase().includes(query)));
  if (recipes.length === 0) return <EmptyState icon="utensils" title={t("food.recipesEmpty")} text={t("food.recipesEmptyText")} />;
  return (
    <div className={k.stack}>
      <input className={k.field} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("food.recipesSearch")} aria-label={t("food.recipesSearch")} />
      <div className={s.recipeGrid}>
        {list.map((r) => (
          <button key={r.id} type="button" className={s.recipeCard} onClick={() => setOpen(r)}>
            <span style={{ fontSize: 16, fontWeight: 500 }}>{r.name}</span>
            <span className={k.muted}>{[t("food.servings", { count: r.servings }), r.prepMinutes != null ? t("food.prep", { min: r.prepMinutes }) : ""].filter(Boolean).join(" · ")}</span>
            {r.tags.length > 0 && (
              <span className={k.inline} style={{ marginTop: 4 }}>
                {r.tags.slice(0, 3).map((x) => (
                  <Badge key={x}>{x}</Badge>
                ))}
              </span>
            )}
          </button>
        ))}
      </div>
      {list.length === 0 && <p className={k.muted}>{t("train.noResults")}</p>}
      <Sheet open={open != null} onClose={() => setOpen(null)} title={open?.name ?? ""} closeLabel={t("common.close")}>
        {open && <RecipeBody recipe={open} />}
      </Sheet>
    </div>
  );
}
