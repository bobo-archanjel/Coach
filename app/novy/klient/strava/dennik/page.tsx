import { createClient } from "@/lib/supabase/server";
import { loadStaples } from "@/lib/foodStaples";
import { getPortalFoodDiary } from "@/lib/portal/data";
import { getUserLocale } from "@/lib/i18n/server";
import { previewResult } from "@/app/portal/dennik/preview";
import { PREVIEW_STAPLES } from "@/app/portal/strava/preview";
import { ClientShell } from "../../../ui/shell";
import { isPreviewOn, loadKlientFrame } from "../../server";
import { DnesState } from "../../dnes/DnesState";
import { StravaHead } from "../StravaHead";
import { DiaryView } from "./DiaryView";

export default async function DennikPage({ searchParams }: { searchParams: Promise<{ preview?: string; date?: string }> }) {
  const { preview, date } = await searchParams;
  const isPreview = isPreviewOn(preview);
  // staples sa načítavajú súbežne s denníkom (len keď denník nevyjde, ostanú nepoužité)
  const [frame, result, staples] = await Promise.all([
    loadKlientFrame(preview),
    Promise.resolve((preview && previewResult(preview)) || getPortalFoodDiary(date)),
    isPreview ? Promise.resolve(PREVIEW_STAPLES) : Promise.all([createClient(), getUserLocale()]).then(([sb, loc]) => loadStaples(sb, loc)),
  ]);
  return (
    <ClientShell active="strava" userName={frame.userName} badges={frame.badges}>
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        <StravaHead active="dennik" />
        {result.state === "ok" ? <DiaryView key={result.data.date} data={result.data} staples={staples} preview={frame.preview} /> : <DnesState state={result.state === "unlinked" ? "unlinked" : "error"} firstName={result.state === "unlinked" ? result.firstName : null} />}
      </div>
    </ClientShell>
  );
}
