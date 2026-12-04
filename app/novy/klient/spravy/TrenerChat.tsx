"use client";

import type { PortalChatMessage } from "@/lib/portal/types";
import { markClientChatSeenAction, sendClientMessageAction } from "@/app/portal/actions";
import { useK } from "../i18n";
import { SpravyHead } from "./SpravyHead";
import { Thread } from "./Thread";

export function TrenerChat({ messages, trainerName, aiKouc, preview }: { messages: PortalChatMessage[]; trainerName: string | null; aiKouc: boolean; preview: boolean }) {
  const t = useK();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <SpravyHead active="trener" aiKouc={aiKouc} title={trainerName ? t("chat.trainerNamed", { name: trainerName }) : t("chat.trainer")} sub={t("chat.sub")} />
      <Thread
        messages={messages}
        sendAction={sendClientMessageAction}
        onSeen={markClientChatSeenAction}
        markerUrl="/api/chat/marker"
        emptyTitle={t("chat.emptyTitle")}
        emptyText={t("chat.emptyText")}
        placeholder={t("chat.placeholder")}
        preview={preview}
      />
    </div>
  );
}
