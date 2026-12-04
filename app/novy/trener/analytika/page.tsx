import { requireTrainer } from "../_data-ostatne/auth";
import { loadAnalytics, type AnalyticsData } from "../_data-ostatne/ostatne";
import { isOstatnePreview } from "../_i18n-ostatne-server";
import { PREVIEW_ANALYTICS, PREVIEW_ROSTER_SUMMARY } from "../_preview/ostatne";
import { AnalyticsView } from "../_ui-ostatne/AnalyticsView";
import { Scope } from "../_ui-ostatne/Scope";

// AI zhrnutie portfólia je server action volaná z tejto stránky
export const maxDuration = 60;

/** Analytika — prehľad naprieč klientmi. */
export default async function AnalytikaPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const preview = isOstatnePreview(await searchParams);
  let data: AnalyticsData;
  if (preview) data = PREVIEW_ANALYTICS;
  else {
    const { supabase, user } = await requireTrainer();
    data = await loadAnalytics(supabase, user.id);
  }
  return (
    <Scope preview={preview}>
      <AnalyticsView data={data} previewSummary={preview ? PREVIEW_ROSTER_SUMMARY : null} />
    </Scope>
  );
}
