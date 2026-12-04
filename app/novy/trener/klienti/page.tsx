import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "../../safeUser";
import { PageHeader } from "../../ui";
import { getTT } from "../_i18n-server";
import { loadRoster, type RosterClient } from "../_data/roster";
import { plural } from "../_ui/format";
import { PREVIEW_ROSTER } from "../_preview/klienti";
import { IS_DEV_PREVIEW } from "../_preview/shell";
import { AddClient } from "./AddClient";
import { KlientiView } from "./KlientiView";

/* Klienti /novy/trener/klienti (pôvodne zoznam z app/dashboard/page.tsx + AddClientForm). Dev náhľad: ?preview=1. */
export default async function KlientiPage({ searchParams }: { searchParams: Promise<{ preview?: string; pridat?: string }> }) {
  const { preview, pridat } = await searchParams;
  const { t } = await getTT();
  let roster: RosterClient[];
  if (preview === "1" && IS_DEV_PREVIEW) roster = PREVIEW_ROSTER;
  else {
    const {
      data: { user },
    } = await getUser();
    if (!user) redirect("/novy/prihlasenie");
    roster = await loadRoster(await createClient(), user.id);
  }
  const careCount = roster.filter((c) => c.state === "active").length;
  return (
    <>
      <PageHeader meta={plural(t, "klienti.count", careCount)} title={t("klienti.title")} actions={<AddClient autoOpen={pridat === "1"} />} />
      <KlientiView roster={roster} />
    </>
  );
}
