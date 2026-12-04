"use client";

import Link from "next/link";
import { useState } from "react";
import { VARIANT_PRICE_EUR } from "@/lib/billing/plans";
import { useN } from "../../i18n";
import { Badge, Button, Checkbox, ChoiceTile, ErrorText } from "../../ui";
import { Screen } from "../Screen";
import f from "../flow.module.css";
import { completeRoleAction } from "../actions";

export type Role = "client" | "trainer";

const FROM_PRICE = Math.min(...Object.values(VARIANT_PRICE_EUR));

export function RoleStep({
  clientAllowed,
  preview,
  previewSelected,
  onDone,
}: {
  clientAllowed: boolean;
  preview?: boolean;
  /** DEV náhľad: vybraná rola a zaškrtnutý súhlas */
  previewSelected?: boolean;
  onDone: (role: Role) => void;
}) {
  const t = useN();
  const [role, setRole] = useState<Role | null>(previewSelected ? "trainer" : null);
  const [consent, setConsent] = useState(Boolean(previewSelected));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = role !== null && consent;

  async function submit() {
    if (!ready || busy || !role) return;
    setBusy(true);
    setError(null);
    const res = preview ? { ok: true, error: null } : await completeRoleAction(role, consent).catch(() => ({ ok: false, error: "generic" as const }));
    setBusy(false);
    if (!res.ok) {
      setError(res.error === "consent" ? t("role.errorConsent") : res.error === "stale" ? t("role.errorStale") : t("common.genericError"));
      return;
    }
    onDone(role);
  }

  return (
    <Screen
      title={t("role.title")}
      actions={
        <Button block onClick={submit} busy={busy} disabled={!ready}>
          {ready ? t("role.cta") : t("role.ctaDisabled")}
        </Button>
      }
    >
      <div className={f.fields}>
        <div role="radiogroup" aria-label={t("role.groupLabel")} className={f.list}>
          <ChoiceTile
            selected={role === "client"}
            disabled={!clientAllowed}
            onSelect={() => setRole("client")}
            title={t("role.client")}
            trailing={clientAllowed ? <Badge tone="moss">{t("role.clientFree")}</Badge> : undefined}
            description={clientAllowed ? t("role.clientDesc") : t("role.clientLocked")}
            describedBy="n-role-client-desc"
          />
          <ChoiceTile
            selected={role === "trainer"}
            onSelect={() => setRole("trainer")}
            title={t("role.trainer")}
            trailing={<span className={f.roleTrailing}>{t("role.trainerPrice", { price: FROM_PRICE })}</span>}
            description={t("role.trainerDesc")}
            describedBy="n-role-trainer-desc"
          />
        </div>

        <Checkbox checked={consent} onChange={(e) => setConsent(e.currentTarget.checked)}>
          {t("role.consentPre")}{" "}
          <Link href="/obchodne-podmienky" target="_blank" rel="noopener noreferrer" className={f.consentLink}>
            {t("role.consentTerms")}
          </Link>{" "}
          {t("role.consentAnd")}{" "}
          <Link href="/ochrana-sukromia" target="_blank" rel="noopener noreferrer" className={f.consentLink}>
            {t("role.consentPrivacy")}
          </Link>
        </Checkbox>
        {error && <ErrorText>{error}</ErrorText>}
      </div>
    </Screen>
  );
}
