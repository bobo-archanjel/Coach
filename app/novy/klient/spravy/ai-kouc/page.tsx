import { getPortalAiChat } from "@/lib/portal/data";
import { PREVIEW } from "@/app/portal/ai-kouc/preview";
import { ClientShell } from "../../../ui/shell";
import { loadKlientFrame } from "../../server";
import { DnesState } from "../../dnes/DnesState";
import { AiChat } from "./AiChat";
import { AiLocked } from "./AiLocked";

export default async function AiKoucPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const { preview } = await searchParams;
  const [frame, result] = await Promise.all([loadKlientFrame(preview), preview === "ok" && process.env.NODE_ENV === "development" ? Promise.resolve(PREVIEW) : getPortalAiChat()]);
  let body: React.ReactNode;
  if (result.state === "ok") {
    const messages = result.data.messages.map((m) => ({
      id: m.id,
      sender: (m.role === "user" ? "client" : "trainer") as "trainer" | "client",
      body: m.body,
      createdAt: m.createdAt,
      exerciseRefs: m.exerciseRefs,
      swaps: m.swaps,
    }));
    body = <AiChat messages={messages} preview={frame.preview} />;
  } else if (result.state === "coach_locked" || result.state === "no_trainer") {
    body = <AiLocked />;
  } else {
    body = <DnesState state={result.state === "unlinked" ? "unlinked" : "error"} firstName={result.state === "unlinked" ? result.firstName : null} />;
  }
  return (
    <ClientShell active="spravy" userName={frame.userName} badges={frame.badges}>
      {body}
    </ClientShell>
  );
}
