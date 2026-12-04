"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PortalMealEntry, PortalNutritionData, PortalRecipe } from "@/lib/portal/types";
import { chooseActiveMealPlanAction } from "@/app/portal/strava/actions";
import { Badge, Card, EmptyState, Select, Sheet, Tabs, useToast } from "../../ui";
import { Bar, SectionHead, fmtNum } from "../_ui/kui";
import { useIntlLocale, useK } from "../i18n";
import { RecipeBody } from "./RecipeBody";
import s from "./strava.module.css";
import k from "../_ui/kui.module.css";

export function NutritionView({ data, preview }: { data: PortalNutritionData; preview: boolean }) {
  const t = useK();
  const locale = useIntlLocale();
  const router = useRouter();
  const toast = useToast();
  const [dayId, setDayId] = useState(data.mealDays[0]?.id ?? "");
  const [recipe, setRecipe] = useState<PortalRecipe | null>(null);
  const [pending, start] = useTransition();
  const day = data.mealDays.find((d) => d.id === dayId) ?? data.mealDays[0] ?? null;
  const g = data.macroGoal;
  const n0 = (n: number) => fmtNum(n, locale, 0);

  function switchPlan(id: string) {
    if (id === data.mealPlanId) return;
    if (preview) return toast(t("common.previewNoSave"));
    start(async () => {
      await chooseActiveMealPlanAction(id);
      router.refresh();
    });
  }

  return (
    <div className={k.stackLg}>
      {g && (
        <Card pad={20}>
          <SectionHead title={t("food.goal")} action={<Badge tone={g.source === "trainer" ? "neutral" : "accent"}>{g.source === "trainer" ? t("train.fromTrainer") : t("train.own")}</Badge>} />
          <p className={s.kcalBig}>
            {n0(g.caloriesTarget)} <span className={k.muted}>kcal</span>
          </p>
          <div className={s.goalGrid}>
            {(
              [
                ["macro.protein", g.proteinG],
                ["macro.carbs", g.carbsG],
                ["macro.fat", g.fatG],
              ] as const
            ).map(([key, v]) => (
              <div key={key}>
                <p className={k.muted}>{t(key)}</p>
                <p style={{ fontSize: 18, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{t("macro.grams", { value: n0(v) })}</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {data.mealDays.length === 0 ? (
        <Card pad={0}>
          <EmptyState icon="utensils" title={t("food.emptyTitle")} text={t("food.emptyText")} />
        </Card>
      ) : (
        <>
          <div className={k.stack}>
            {data.plans.length > 1 && (
              <Select label={t("food.activePlan")} value={data.mealPlanId ?? ""} disabled={pending} onChange={(e) => switchPlan(e.target.value)}>
                {data.plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
            {data.plans.length <= 1 && data.mealPlanName && <p style={{ fontWeight: 500 }}>{data.mealPlanName}</p>}
            {data.mealDays.length > 1 && (
              <Tabs variant="segmented" label={t("food.days")} value={day?.id ?? ""} onChange={setDayId} items={data.mealDays.map((d) => ({ value: d.id, label: d.name }))} />
            )}
          </div>
          {day && (
            <Card pad={20}>
              <SectionHead title={day.name} sub={t("food.dayKcal", { kcal: n0(day.totalKcal) })} />
              {g && <Bar value={day.totalKcal} max={g.caloriesTarget} label={t("food.dayKcal", { kcal: n0(day.totalKcal) })} />}
              <div style={{ marginTop: 8 }}>
                {day.groups.map((grp) => (
                  <section key={grp.slotLabel} className={s.slot}>
                    <div className={s.slotHead}>
                      <h3 className={s.slotName}>{grp.slotLabel}</h3>
                      <span className={s.entryMeta}>{n0(grp.entries.reduce((a, e) => a + e.kcal, 0))} kcal</span>
                    </div>
                    {grp.entries.map((e, i) => (
                      <EntryRow key={i} e={e} recipe={e.recipeId ? (data.recipes?.[e.recipeId] ?? null) : null} onRecipe={setRecipe} />
                    ))}
                  </section>
                ))}
              </div>
            </Card>
          )}
        </>
      )}

      <Sheet open={recipe != null} onClose={() => setRecipe(null)} title={recipe?.name ?? ""} closeLabel={t("common.close")}>
        {recipe && <RecipeBody recipe={recipe} />}
      </Sheet>
    </div>
  );
}

function EntryRow({ e, recipe, onRecipe }: { e: PortalMealEntry; recipe: PortalRecipe | null; onRecipe: (r: PortalRecipe) => void }) {
  const t = useK();
  const locale = useIntlLocale();
  const meta = `${fmtNum(e.grams, locale, 0)} g · ${fmtNum(e.kcal, locale, 0)} kcal`;
  const body = (
    <>
      <span>{e.name}</span>
      <span className={s.entryMeta}>{meta}</span>
    </>
  );
  return (
    <div className={s.entry}>
      {recipe ? (
        <button type="button" className={s.entryBtn} onClick={() => onRecipe(recipe)} aria-label={t("food.openRecipe", { name: e.name })}>
          {body}
        </button>
      ) : (
        body
      )}
    </div>
  );
}
