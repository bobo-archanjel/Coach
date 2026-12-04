"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Badge, Button, Card, EmptyState, PageHeader, type Tone } from "../../ui";
import { generateRosterSummaryAction } from "@/app/dashboard/analytika/actions";
import { clientStatus } from "@/lib/dashboard/portfolioStatus";
import { intlLocale, type Locale } from "@/lib/i18n/locales";
import type { AnalyticsData } from "../_data-ostatne/ostatne";
import { useO } from "../_i18n-ostatne";
import { Locked, PLink } from "./Common";
import o from "./o.module.css";

const tone = (pct: number | null): Tone => (pct == null ? "neutral" : pct >= 70 ? "moss" : pct < 40 ? "amber" : "neutral");

function Stat({ value, label, emphasis }: { value: number; label: string; emphasis?: boolean }) {
  return (
    <Card pad={16}>
      <span style={{ display: "block", fontSize: 32, lineHeight: 1.1, fontWeight: 500, letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums", color: emphasis && value > 0 ? "var(--accent-ink)" : undefined }}>{value}</span>
      <span className={o.sub}>{label}</span>
    </Card>
  );
}

/** /novy/trener/analytika — prehľad naprieč klientmi: zdravie portfólia, nedávne PR, AI signály, zoznam od najrizikovejších. */
export function AnalyticsView({ data, previewSummary }: { data: AnalyticsData; previewSummary?: string | null }) {
  const t = useTranslations("analytics");
  const to = useO();
  const locale = useLocale() as Locale;
  const [pending, start] = useTransition();
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const date = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString(intlLocale(locale), { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" }) : t("never"));
  const ago = (iso: string) => {
    const days = Math.round((Date.now() - new Date(`${iso}T12:00:00Z`).getTime()) / 86_400_000);
    return days <= 0 ? t("today") : days === 1 ? t("yesterday") : t("daysAgo", { count: days });
  };
  const health = { ok: 0, watch: 0, risk: 0, none: 0 };
  for (const r of data.rows) health[clientStatus(r.data)]++;

  return (
    <div className={o.page}>
      <PageHeader meta={data.clients.length === 0 ? t("noClients") : t("sorted", { count: data.clients.length })} title={t("title")} />
      {data.failed ? (
        <p className={`${o.notice} ${o.noticeError}`}>{t("loadFailed")}</p>
      ) : data.rows.length === 0 ? (
        <Card pad={0}>
          <EmptyState icon="users" title={t("emptyTitle")} text={t("emptyText")} />
        </Card>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 16 }}>
            <Stat value={health.ok} label={t("ok")} />
            <Stat value={health.watch} label={t("watch")} />
            <Stat value={health.risk} label={t("risk")} emphasis />
            {health.none > 0 && <Stat value={health.none} label={t("none")} />}
          </div>

          <div className={`${o.cols} ${o.cols2}`} style={{ alignItems: "start" }}>
            {data.prs.length > 0 && (
              <Card pad={0}>
                <div className={o.groupHead}>
                  <h2 className={o.h2}>{t("prTitle")}</h2>
                </div>
                <ul className={o.list}>
                  {data.prs.map((p, i) => (
                    <li key={`${p.clientId}-${i}`}>
                      <PLink to={`/novy/trener/klienti/${p.clientId}`} className={o.listRow}>
                        <span className={o.rowMain}>
                          <span className={o.rowTitle}>{p.client}</span>
                          <span className={o.rowMeta}>{p.exercise}</span>
                        </span>
                        <span className={o.rowEnd}>
                          <span className={o.num} style={{ color: "var(--text)" }}>
                            {p.weight} kg × {p.reps}
                          </span>
                          <span className={o.muted}>{ago(p.on)}</span>
                        </span>
                      </PLink>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {data.insights.length > 0 && (
              <Card pad={0}>
                <div className={o.groupHead}>
                  <h2 className={o.h2}>{t("aiTitle")}</h2>
                </div>
                <ul className={o.list}>
                  {data.insights.map((i) => (
                    <li key={i.topic} className={o.listRow}>
                      <span className={o.rowMain}>
                        <span className={o.rowTitle}>{i.label}</span>
                      </span>
                      <span className={o.rowEnd}>{t("aiAsked", { count: i.clientCount })}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>

          <Card>
            <h2 className={o.h2} style={{ marginBottom: 12 }}>
              {t("summaryTitle")}
            </h2>
            {!data.aiSummaries ? (
              <Locked title={to("meal.aiLockedTitle")} cta={to("meal.seePlans")} />
            ) : (
              <>
                {!previewSummary && (
                  <Button
                    variant="secondary"
                    size="sm"
                    busy={pending}
                    onClick={() =>
                      start(async () => {
                        const r = await generateRosterSummaryAction();
                        setSummary(r.summary);
                        setError(r.error);
                      })
                    }
                  >
                    {pending ? t("generating") : t("summarize")}
                  </Button>
                )}
                {error && (
                  <p className={o.err} style={{ marginTop: 8 }}>
                    {error}
                  </p>
                )}
                {(previewSummary ?? summary) && <p style={{ marginTop: 12, whiteSpace: "pre-wrap", fontSize: 15, lineHeight: "24px", maxWidth: 760 }}>{previewSummary ?? summary}</p>}
              </>
            )}
          </Card>

          <Card pad={0}>
            <div className={o.groupHead}>
              <h2 className={o.h2}>{to("nav.klienti")}</h2>
              <span className={`${o.muted} ${o.num}`}>{data.rows.length}</span>
            </div>
            <ul className={o.list}>
              {data.rows.map(({ id, name, data: d }) => (
                <li key={id}>
                  <PLink to={`/novy/trener/klienti/${id}`} className={o.listRow} style={{ flexWrap: "wrap" }}>
                    <span className={o.rowMain} style={{ flexBasis: 180 }}>
                      <span className={o.rowTitle}>{name}</span>
                      <span className={o.rowMeta}>
                        {d.latestWeightKg != null ? `${d.latestWeightKg} kg` : t("noWeight")}
                        {d.weightDeltaKg != null && t("weightDelta", { delta: `${d.weightDeltaKg > 0 ? "+" : ""}${d.weightDeltaKg}` })}
                      </span>
                    </span>
                    <span className={o.rowEnd} style={{ flex: "0 1 auto", minWidth: 0, flexWrap: "wrap", justifyContent: "flex-end" }}>
                      <Badge tone={tone(d.nutritionPct30)}>{d.nutritionPct30 != null ? t("nutritionPct", { pct: d.nutritionPct30 }) : t("nutritionNoGoal")}</Badge>
                      <Badge tone={tone(d.trainingPct30)}>{t("trainingPct", { pct: d.trainingPct30 })}</Badge>
                      {d.planCompletionPct30 != null && <Badge tone={tone(d.planCompletionPct30)}>{t("planPct", { pct: d.planCompletionPct30 })}</Badge>}
                      <span className={o.muted}>{t("lastTraining", { date: date(d.lastTrainedOn) })}</span>
                    </span>
                  </PLink>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
