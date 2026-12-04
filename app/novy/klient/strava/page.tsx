import { getPortalNutrition } from "@/lib/portal/data";
import { previewResult } from "@/app/portal/strava/preview";
import { ClientShell } from "../../ui/shell";
import { loadKlientFrame } from "../server";
import { DnesState } from "../dnes/DnesState";
import { StravaHead } from "./StravaHead";
import { NutritionView } from "./NutritionView";

export default async function StravaPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const { preview } = await searchParams;
  const [frame, result] = await Promise.all([loadKlientFrame(preview), Promise.resolve((preview && previewResult(preview)) || getPortalNutrition())]);
  return (
    <ClientShell active="strava" userName={frame.userName} badges={frame.badges}>
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        <StravaHead active="plan" />
        {result.state === "ok" ? <NutritionView data={result.data} preview={frame.preview} /> : <DnesState state="error" firstName={null} />}
      </div>
    </ClientShell>
  );
}
