"use client";

import { TRIAL_CLIENT_LIMIT, VARIANT_PRICE_EUR } from "@/lib/billing/plans";
import { useN } from "../../i18n";
import { Button, Card } from "../../ui";
import { Screen } from "../Screen";
import f from "../flow.module.css";

/** „14 dní zadarmo“ — ceny z lib/billing/plans.ts (jediný zdroj pravdy), nie napevno. */
export function TrialStep({ onStart }: { onStart: () => void }) {
  const t = useN();
  const rows = [
    {
      name: t("trial.starter"),
      desc: t("trial.starterDesc"),
      price: t("trial.starterPrice", { from: VARIANT_PRICE_EUR.starter5, to: VARIANT_PRICE_EUR.starter10 }),
    },
    { name: t("trial.pro"), desc: t("trial.proDesc"), price: t("trial.price", { price: VARIANT_PRICE_EUR.pro }) },
    { name: t("trial.business"), desc: t("trial.businessDesc"), price: t("trial.price", { price: VARIANT_PRICE_EUR.business }) },
  ];
  return (
    <Screen
      title={t("trial.title")}
      sub={t("trial.sub", { limit: TRIAL_CLIENT_LIMIT })}
      actions={
        <>
          <Button block onClick={onStart}>
            {t("trial.cta")}
          </Button>
          <p className={f.foot}>{t("trial.foot")}</p>
        </>
      }
    >
      <p className={f.sub}>{t("trial.after")}</p>
      <Card as="section" pad={20} className={f.trialBody} aria-labelledby="n-plans">
        <h2 className={f.panelTitle} id="n-plans">
          {t("trial.plans")}
        </h2>
        {rows.map((r) => (
          <div key={r.name} className={f.planRow}>
            <span className={f.planName}>
              {r.name}
              <span className={f.planDesc}>{r.desc}</span>
            </span>
            <span className={f.planPrice}>{r.price}</span>
          </div>
        ))}
      </Card>
    </Screen>
  );
}
