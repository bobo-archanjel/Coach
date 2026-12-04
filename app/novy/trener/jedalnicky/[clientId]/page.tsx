import { notFound } from "next/navigation";
import { requireTrainer } from "../../_data-ostatne/auth";
import { loadJedalnickyHome, type JedalnickyHome } from "../../_data-ostatne/jedalnicky";
import { isOstatnePreview } from "../../_i18n-ostatne-server";
import { PREVIEW_AI_CLIENTS, PREVIEW_PLAN_LIST } from "../../_preview/jedalnicky";
import { ClientPlansView } from "../../_ui-ostatne/HomeViews";
import { Scope } from "../../_ui-ostatne/Scope";

export const maxDuration = 120;

/** Jedálničky jedného klienta (pôvodná stránka len presmerovala na detail klienta). */
export default async function ClientPlansPage({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams: Promise<{ preview?: string }> }) {
  const { clientId } = await params;
  const preview = isOstatnePreview(await searchParams);
  let data: JedalnickyHome;
  if (preview) data = { clients: PREVIEW_AI_CLIENTS, plans: PREVIEW_PLAN_LIST, aiEnabled: true, recipesEnabled: true };
  else {
    const { supabase, user } = await requireTrainer();
    data = await loadJedalnickyHome(supabase, user.id);
  }
  const client = data.clients.find((c) => c.id === clientId);
  if (!client) notFound();
  return (
    <Scope preview={preview}>
      <ClientPlansView client={client} plans={data.plans.filter((p) => p.clientId === clientId)} aiEnabled={data.aiEnabled} />
    </Scope>
  );
}
