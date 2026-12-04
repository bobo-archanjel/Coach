import { notFound } from "next/navigation";
import { requireTrainer } from "../../../_data-ostatne/auth";
import { loadMealPlanBuilder, type BuilderData } from "../../../_data-ostatne/jedalnicky";
import { isOstatnePreview } from "../../../_i18n-ostatne-server";
import { PREVIEW_DAYS, PREVIEW_FOODS, PREVIEW_PLAN, PREVIEW_RECIPES, PREVIEW_TARGET } from "../../../_preview/jedalnicky";
import { MealBuilder } from "../../../_ui-ostatne/MealBuilder";
import { Scope } from "../../../_ui-ostatne/Scope";

export default async function MealPlanPage({ params, searchParams }: { params: Promise<{ planId: string }>; searchParams: Promise<{ preview?: string }> }) {
  const { planId } = await params;
  const preview = isOstatnePreview(await searchParams);
  let data: BuilderData | null;
  if (preview) data = { ...PREVIEW_PLAN, days: PREVIEW_DAYS, library: PREVIEW_FOODS, recipes: PREVIEW_RECIPES, target: PREVIEW_TARGET };
  else {
    const { supabase, user } = await requireTrainer();
    data = await loadMealPlanBuilder(supabase, user.id, planId);
  }
  if (!data) notFound();
  return (
    <Scope preview={preview}>
      <MealBuilder data={data} />
    </Scope>
  );
}
