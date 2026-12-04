"use client";

import { PageHeader, StickyGlass } from "../../ui";
import { SegLinks } from "../_ui/kui";
import { useK } from "../i18n";

/** Hlavička Správ; segment AI kouč sa ukáže len keď to tarifa trénera dovoľuje. */
export function SpravyHead({ active, aiKouc, title, sub, actions }: { active: "trener" | "ai"; aiKouc: boolean; title?: string; sub?: string; actions?: React.ReactNode }) {
  const t = useK();
  // display: contents — hlavička a prepínač sú priamo v toku stránky, inak by sa nemohli prilepiť
  return (
    <div style={{ display: "contents" }}>
      <PageHeader title={title ?? t("nav.messages")} meta={sub} actions={actions} />
      {aiKouc && (
        <StickyGlass style={{ marginTop: -8 }}>
      <SegLinks
          label={t("chat.sections")}
          active={active}
          items={[
            { key: "trener", href: "/novy/klient/spravy", label: t("chat.trainer") },
            { key: "ai", href: "/novy/klient/spravy/ai-kouc", label: t("chat.aiCoach") },
          ]}
        />
      </StickyGlass>
      )}
    </div>
  );
}
