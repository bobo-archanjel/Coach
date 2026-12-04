import { getPortalTraining } from "@/lib/portal/data";
import { previewResult } from "@/app/portal/trening/preview";
import { ClientShell } from "../../ui/shell";
import { loadKlientFrame } from "../server";
import { DnesState } from "../dnes/DnesState";
import { TreningView } from "./TreningView";

export default async function TreningPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const { preview } = await searchParams;
  const [frame, result] = await Promise.all([loadKlientFrame(preview), Promise.resolve((preview && previewResult(preview)) || getPortalTraining())]);
  return (
    <ClientShell active="trening" userName={frame.userName} badges={frame.badges}>
      {result.state === "ok" ? <TreningView data={result.data} preview={frame.preview} /> : <DnesState state="error" firstName={null} />}
    </ClientShell>
  );
}
