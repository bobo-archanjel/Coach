import { requireTrainer } from "../_data-ostatne/auth";
import { loadLeads } from "../_data-ostatne/ostatne";
import { isOstatnePreview } from "../_i18n-ostatne-server";
import { PREVIEW_LEADS } from "../_preview/ostatne";
import { LeadsListView } from "../_ui-ostatne/LeadsViews";
import { Scope } from "../_ui-ostatne/Scope";

/** Záujemcovia z verejnej stránky (RLS: len vlastní). */
export default async function ZaujemcoviaPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const preview = isOstatnePreview(await searchParams);
  let data: { rows: typeof PREVIEW_LEADS; error: boolean; unlocked: boolean };
  if (preview) data = { rows: PREVIEW_LEADS, error: false, unlocked: true };
  else {
    const { supabase, user } = await requireTrainer();
    data = await loadLeads(supabase, user.id);
  }
  return (
    <Scope preview={preview}>
      <LeadsListView rows={data.rows} error={data.error} unlocked={data.unlocked} />
    </Scope>
  );
}
