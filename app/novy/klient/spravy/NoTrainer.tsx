"use client";

import { EmptyState } from "../../ui";
import { useK } from "../i18n";

export function NoTrainer() {
  const t = useK();
  return <EmptyState icon="message" title={t("chat.noTrainer")} text={t("chat.noTrainerText")} />;
}
