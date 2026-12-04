import { requireTrainer } from "../_data-ostatne/auth";
import { loadChallenges, type ChallengesData } from "../_data-ostatne/ostatne";
import { isOstatnePreview } from "../_i18n-ostatne-server";
import { PREVIEW_CHALLENGES } from "../_preview/ostatne";
import { ChallengesView } from "../_ui-ostatne/ChallengesView";
import { Scope } from "../_ui-ostatne/Scope";

/** Výzvy pre klientov (všetky tarify; limity v lib/billing/plans.ts, zápisy znova overuje server). */
export default async function VyzvyPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const preview = isOstatnePreview(await searchParams);
  let data: ChallengesData;
  if (preview) data = PREVIEW_CHALLENGES;
  else {
    const { supabase, user } = await requireTrainer();
    data = await loadChallenges(supabase, user.id);
  }
  return (
    <Scope preview={preview}>
      <ChallengesView data={data} />
    </Scope>
  );
}
