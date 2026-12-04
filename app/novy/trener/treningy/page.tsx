import { TrScope } from "./_i18n-server";
import { loadPlansPage } from "./data";
import { PlansView } from "./_ui/PlansView";

/** Zoznam tréningových plánov + nový plán (ručne / AI). Dev náhľad: ?preview=1 (alebo empty). */
export default async function TreningyPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const sp = await searchParams;
  const { plans, clients, preview } = await loadPlansPage(sp);
  return (
    <TrScope>
      <PlansView plans={plans} clients={clients} preview={preview} />
    </TrScope>
  );
}
