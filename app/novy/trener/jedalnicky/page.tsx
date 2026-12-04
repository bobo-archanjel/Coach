import { requireTrainer } from "../_data-ostatne/auth";
import { loadJedalnickyHome, type JedalnickyHome } from "../_data-ostatne/jedalnicky";
import { isOstatnePreview } from "../_i18n-ostatne-server";
import { PREVIEW_AI_CLIENTS, PREVIEW_PLAN_LIST } from "../_preview/jedalnicky";
import { MealHomeView } from "../_ui-ostatne/HomeViews";
import { Scope } from "../_ui-ostatne/Scope";

// AI generátor jedálnička (server action) čaká na odpoveď modelu — dlhšie než bežná akcia
export const maxDuration = 120;

export default async function JedalnickyPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const preview = isOstatnePreview(await searchParams);
  let data: JedalnickyHome;
  if (preview) data = { clients: PREVIEW_AI_CLIENTS, plans: PREVIEW_PLAN_LIST, aiEnabled: true, recipesEnabled: true };
  else {
    const { supabase, user } = await requireTrainer();
    data = await loadJedalnickyHome(supabase, user.id);
  }
  return (
    <Scope preview={preview}>
      <MealHomeView data={data} />
    </Scope>
  );
}
