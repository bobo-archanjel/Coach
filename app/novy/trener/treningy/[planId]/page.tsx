import { TrScope } from "../_i18n-server";
import { loadBuilder, previewOf } from "../data";
import { PlanBuilder } from "../_ui/PlanBuilder";

/** Builder tréningového plánu (dni, cviky, knižnica). Dev náhľad: ?preview=1|live|pending|done|empty. */
export default async function PlanPage({ params, searchParams }: { params: Promise<{ planId: string }>; searchParams: Promise<{ preview?: string }> }) {
  const [{ planId }, sp] = await Promise.all([params, searchParams]);
  const data = await loadBuilder(planId, sp);
  return (
    <TrScope>
      <PlanBuilder data={data} preview={!!previewOf(sp)} />
    </TrScope>
  );
}
