"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { ChatMessage } from "@/app/components/ChatThread";
import { applyAiExerciseSwapAction, resetAiKoucConversationAction, sendAiKoucMessageAction } from "@/app/portal/ai-kouc/actions";
import { Button, useToast } from "../../../ui";
import { useK } from "../../i18n";
import { SpravyHead } from "../SpravyHead";
import { Thread } from "../Thread";

export function AiChat({ messages, preview }: { messages: ChatMessage[]; preview: boolean }) {
  const t = useK();
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <SpravyHead
        active="ai"
        aiKouc
        title={t("chat.aiCoach")}
        sub={t("chat.aiSub")}
        actions={
          messages.length > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              busy={pending}
              onClick={() => {
                if (preview) return toast(t("common.previewNoSave"));
                start(async () => {
                  await resetAiKoucConversationAction();
                  router.refresh();
                });
              }}
            >
              {t("chat.aiReset")}
            </Button>
          ) : undefined
        }
      />
      <p style={{ fontSize: 13, lineHeight: "18px", color: "var(--text-3)" }}>{t("chat.aiNotice")}</p>
      <Thread
        messages={messages}
        sendAction={sendAiKoucMessageAction}
        pollMs={0}
        emptyTitle={t("chat.aiEmptyTitle")}
        emptyText={t("chat.aiEmptyText")}
        placeholder={t("chat.aiPlaceholder")}
        applySwap={applyAiExerciseSwapAction}
        preview={preview}
      />
    </div>
  );
}
