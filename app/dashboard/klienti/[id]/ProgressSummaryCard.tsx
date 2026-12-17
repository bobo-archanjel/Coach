"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState, useState } from "react";
import { generateProgressSummaryAction, type ProgressSummaryState } from "../actions";
import { BuilderDialog } from "@/app/components/BuilderDialog";
import { AppLink as Link } from "@/app/components/AppLink";
import { useBilling } from "../../BillingContext";
import styles from "../../dashboard.module.css";
import pa from "@/app/components/planActions.module.css";
import d from "@/app/components/builderDialog.module.css";
import { ActionSparkIcon } from "@/app/components/ActionIcons";

const initialState: ProgressSummaryState = { summary: null, error: null };

/**
 * AI zhrnutie pokroku — tlačidlo vedľa záložiek detailu klienta (on-demand, žiadny cron, nikdy
 * automaticky pri otvorení stránky). Prvý klik otvorí okno a spustí generovanie; zatvorenie a
 * znovuotvorenie ukáže posledný výsledok bez nového volania, nové len na „Vygenerovať znova“.
 * `pending` zablokuje tlačidlo aj „znova“, nech nevzniknú dve súbežné (a plytvajúce) volania Claude
 * — server action má navyše vlastný denný rate-limit (lib/ai/rateLimit.ts).
 * Funkcia mimo tarify: tlačidlo so zámkom vedie na Predplatné (server akciu odmietne aj tak).
 */
export function ProgressSummaryButton({ clientId }: { clientId: string }) {
  const t = useTranslations("clientDetail.aiSummary");
  const billing = useBilling();
  const [state, formAction, pending] = useActionState(generateProgressSummaryAction, initialState);
  const [open, setOpen] = useState(false);

  if (!billing.features.aiSummaries) {
    return (
      <Link
        href="/dashboard/predplatne"
        className={styles.clientTabsAside}
        aria-label={t("locked")}
        title={t("locked")}
        data-testid="progress-summary-locked"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="4" y="11" width="16" height="9" rx="2.5" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
        <span className={styles.clientTabsAsideText}>{t("title")}</span>
      </Link>
    );
  }

  function generate() {
    if (pending) return;
    const fd = new FormData();
    fd.set("client_id", clientId);
    startTransition(() => formAction(fd));
  }

  function openDialog() {
    if (pending) {
      setOpen(true);
      return;
    }
    setOpen(true);
    if (!state.summary && !state.error) generate();
  }

  return (
    <>
      <button
        type="button"
        className={styles.clientTabsAside}
        onClick={openDialog}
        disabled={pending}
        aria-label={t("title")}
        title={t("title")}
        data-testid="progress-summary-open"
      >
        <ActionSparkIcon />
        <span className={styles.clientTabsAsideText}>{t("title")}</span>
      </button>

      {open && (
        <BuilderDialog title={t("title")} closeLabel={t("close")} onClose={() => setOpen(false)}>
          <div data-testid="progress-summary-dialog" aria-live="polite" style={{ display: "grid", gap: 12 }}>
            {pending && <p className={styles.noWorkouts}>{t("generating")}</p>}
            {!pending && state.error && <p className={d.error}>{state.error}</p>}
            {!pending && state.summary && (
              <p className={styles.infoValue} style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                {state.summary}
              </p>
            )}
          </div>
          {!pending && (
            <div className={d.actions}>
              <button type="button" className={`${pa.action} ${pa.small}`} onClick={generate} data-testid="progress-summary-regenerate">
                <ActionSparkIcon />
                {t("regenerate")}
              </button>
            </div>
          )}
        </BuilderDialog>
      )}
    </>
  );
}
