"use client";

import { useRouter } from "next/navigation";
import { Button, EmptyState } from "../../ui";
import { useK } from "../i18n";

/** Prázdne a chybové stavy obrazoviek (neprepojený klient, chyba načítania). */
export function DnesState({ state }: { state: "unlinked" | "error"; firstName?: string | null }) {
  const t = useK();
  const router = useRouter();
  if (state === "error") {
    return <EmptyState icon="alert" title={t("state.loadFailed")} text={t("state.retryLater")} action={<Button variant="secondary" onClick={() => router.refresh()}>{t("common.retry")}</Button>} />;
  }
  return <EmptyState icon="user" title={t("state.unlinkedTitle")} text={t("state.unlinked")} />;
}
