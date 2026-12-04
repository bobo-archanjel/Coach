import { notFound } from "next/navigation";
import { requireTrainer } from "../../_data-ostatne/auth";
import { loadLead } from "../../_data-ostatne/ostatne";
import { isOstatnePreview } from "../../_i18n-ostatne-server";
import { PREVIEW_LEAD } from "../../_preview/ostatne";
import { LeadDetailView } from "../../_ui-ostatne/LeadsViews";
import { Scope } from "../../_ui-ostatne/Scope";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ZaujemcaDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ preview?: string }> }) {
  const { id } = await params;
  const preview = isOstatnePreview(await searchParams);
  let lead = preview ? PREVIEW_LEAD : null;
  let mailReady = preview;
  if (!preview) {
    if (!UUID.test(id)) notFound();
    const { supabase, user } = await requireTrainer();
    ({ lead, mailReady } = await loadLead(supabase, user.id, id));
  }
  if (!lead) notFound();
  return (
    <Scope preview={preview}>
      <LeadDetailView lead={lead} mailReady={mailReady} />
    </Scope>
  );
}
