"use client";

import { EmptyState } from "../../../ui";
import { useK } from "../../i18n";

export function AiLocked() {
  const t = useK();
  return <EmptyState icon="info" title={t("chat.aiLockedTitle")} text={t("chat.aiLockedText")} />;
}
