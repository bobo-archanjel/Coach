import { getPortalChat } from "@/lib/portal/data";
import { previewResult } from "@/app/portal/chat/preview";
import { ClientShell } from "../../ui/shell";
import { loadKlientFrame } from "../server";
import { DnesState } from "../dnes/DnesState";
import { SpravyHead } from "./SpravyHead";
import { TrenerChat } from "./TrenerChat";
import { NoTrainer } from "./NoTrainer";

export default async function SpravyPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const { preview } = await searchParams;
  const [frame, result] = await Promise.all([loadKlientFrame(preview), Promise.resolve((preview && previewResult(preview)) || getPortalChat())]);
  let body: React.ReactNode;
  if (result.state === "ok") {
    body = <TrenerChat messages={result.data.messages} trainerName={result.data.trainerName} aiKouc={frame.aiKoucVisible} preview={frame.preview} />;
  } else if (result.state === "no_trainer") {
    body = (
      <>
        <SpravyHead active="trener" aiKouc={false} />
        <NoTrainer />
      </>
    );
  } else {
    body = <DnesState state={result.state === "unlinked" ? "unlinked" : "error"} firstName={result.state === "unlinked" ? result.firstName : null} />;
  }
  return (
    <ClientShell active="spravy" userName={frame.userName} badges={frame.badges}>
      {body}
    </ClientShell>
  );
}
