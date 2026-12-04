import { PageSkeleton } from "../../ui";
import { ClientShell, type ClientNavKey } from "../../ui/shell";

/** Kostra klientskej trasy: obal (sidebar / spodná lišta) ostáva, obsah nahrádza kostra. Meno a odznaky
 *  prídu so skutočnou stránkou — obal je rovnaký, takže sa nič neposunie. */
export function KlientLoading({ active, variant, meta = true, actions = 0, tabs = 0 }: { active: ClientNavKey; variant: Parameters<typeof PageSkeleton>[0]["variant"]; meta?: boolean; actions?: number; tabs?: number }) {
  return (
    <ClientShell active={active} userName="">
      <PageSkeleton variant={variant} meta={meta} actions={actions} tabs={tabs} />
    </ClientShell>
  );
}
