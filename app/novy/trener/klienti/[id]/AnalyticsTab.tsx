"use client";

import Link from "next/link";
import { useActionState } from "react";
import { generateProgressSummaryAction, type ProgressSummaryState } from "@/app/dashboard/klienti/actions";
import { useBilling } from "@/app/dashboard/BillingContext";
import { BlockFallback, Button, Card, ErrorText } from "../../../ui";
import { useTT, useTrainerLocale } from "../../_i18n";
import dynamic from "next/dynamic";

import type { ClientDetail } from "../../_data/klient";
import s from "./detail.module.css";

const LineChart = dynamic(() => import("../../_ui/LineChart").then((m) => m.LineChart), { loading: () => <BlockFallback height={180} /> });

const initial: ProgressSummaryState = { summary: null, error: null };

function AiSummary({ clientId }: { clientId: string }) {
  const t = useTT();
  const billing = useBilling();
  const [state, action, pending] = useActionState(generateProgressSummaryAction, initial);
  if (!billing.features.aiSummaries) {
    return (
      <Card>
        <h2 className={s.cardTitle}>{t("klient.an.ai.title")}</h2>
        <p className={s.sub}>{t("klient.an.ai.locked")}</p>
        <Link href="/novy/trener/predplatne" className={s.link}>
          {t("klient.an.ai.lockedCta")}
        </Link>
      </Card>
    );
  }
  return (
    <Card>
      <h2 className={s.cardTitle}>{t("klient.an.ai.title")}</h2>
      <form action={action} style={{ marginTop: 12 }}>
        <input type="hidden" name="client_id" value={clientId} />
        <Button type="submit" size="sm" variant="secondary" busy={pending}>
          {pending ? t("klient.an.ai.generating") : t("klient.an.ai.generate")}
        </Button>
      </form>
      {state.error && <ErrorText>{state.error}</ErrorText>}
      {state.summary && <p className={s.summary}>{state.summary}</p>}
    </Card>
  );
}

export function AnalyticsTab({ clientId, analytics }: { clientId: string; analytics: ClientDetail["analytics"] }) {
  const t = useTT();
  const intl = useTrainerLocale();
  const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v)} %`);
  const points = analytics.metrics
    .filter((m) => m.weightKg != null)
    .map((m) => ({ x: new Date(m.measuredOn).getTime(), y: m.weightKg as number, label: new Date(m.measuredOn).toLocaleDateString(intl) }));
  const last = points[points.length - 1];
  return (
    <div className={s.stack}>
      <div className={s.statGrid}>
        {(
          [
            ["klient.an.training", analytics.trainPct30],
            ["klient.an.plan", analytics.planPct30],
            ["klient.an.food", analytics.foodPct30],
          ] as const
        ).map(([k, v]) => (
          <Card key={k} pad={16}>
            <span className={s.sub}>{t(k)}</span>
            <b className={s.big}>{pct(v)}</b>
            {v == null && <span className={s.sub}>{t("klient.an.noData")}</span>}
          </Card>
        ))}
      </div>
      <Card>
        <div className={s.secHead}>
          <h2 className={s.cardTitle}>{t("klient.an.weight")}</h2>
          {last && <span className={`${s.sub} ${s.num}`}>{last.y} kg</span>}
        </div>
        {points.length === 0 ? (
          <p className={s.sub}>{t("klient.an.weightEmpty")}</p>
        ) : (
          <LineChart points={points} unit="kg" ariaLabel={t("klient.an.weightAria")} formatX={(x) => new Date(x).toLocaleDateString(intl, { day: "numeric", month: "numeric" })} />
        )}
      </Card>
      <Card>
        <h2 className={s.cardTitle}>{t("klient.an.prs")}</h2>
        {analytics.prs.length === 0 ? (
          <p className={s.sub}>{t("klient.an.prsEmpty")}</p>
        ) : (
          <ul className={s.sets} style={{ marginTop: 8 }}>
            {analytics.prs.map((p) => (
              <li key={p.exercise}>
                <span>{p.exercise}</span>
                <span className={s.num}>{t("klient.an.prsLine", { kg: p.bestWeightKg, reps: p.reps ?? "–" })}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <AiSummary clientId={clientId} />
    </div>
  );
}
