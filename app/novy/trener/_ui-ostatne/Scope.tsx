import type { ReactNode } from "react";
import { MESSAGES } from "@/messages";
import { ScopedMessages } from "@/app/components/ScopedMessages";
import { scopedMessages } from "@/lib/i18n/clientMessages";
import { OstatneProvider } from "../_i18n-ostatne";
import { loadOstatneMessages } from "../_i18n-ostatne-server";

/** Obal každej stránky tejto oblasti: texty pôvodných menných priestorov (next-intl) + vlastné texty + príznak náhľadu. */
export async function Scope({ preview = false, children }: { preview?: boolean; children: ReactNode }) {
  const { messages, locale } = await loadOstatneMessages();
  return (
    <ScopedMessages extra={scopedMessages(MESSAGES[locale], "dashboard") as Record<string, unknown>}>
      <OstatneProvider messages={messages} preview={preview}>
        {children}
      </OstatneProvider>
    </ScopedMessages>
  );
}
