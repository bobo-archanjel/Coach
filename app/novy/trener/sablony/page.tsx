import { TrScope } from "../treningy/_i18n-server";
import { loadTemplates } from "../treningy/data";
import { TemplatesView } from "../treningy/_ui/TemplatesView";

/** Šablóny trénera (tréningové / jedálničkové). Dev náhľad: ?preview=1. */
export default async function SablonyPage({ searchParams }: { searchParams: Promise<{ preview?: string; typ?: string }> }) {
  const sp = await searchParams;
  const data = await loadTemplates(sp);
  return (
    <TrScope>
      <TemplatesView {...data} initialKind={sp.typ === "jedalnicky" ? "meal" : "workout"} preview={!!sp.preview && process.env.NODE_ENV !== "production"} />
    </TrScope>
  );
}
