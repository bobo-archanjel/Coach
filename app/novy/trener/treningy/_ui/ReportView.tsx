"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Badge, Button, Card, ChoiceTile, Dialog, Icon, ErrorText, useToast } from "../../../ui";
import { DEFAULT_PROGRESSION, PROGRESSION_OPTIONS, type PlanReview, type ReviewInsight } from "@/lib/portal/planReview";
import { formatCompletedDate } from "@/lib/workouts/completed";
import type { Locale } from "@/lib/i18n/locales";
import { createProgressedPlan } from "../actions";
import { useTr, useTrN, useTrLocale } from "../_i18n";
import { CompareList as Compare } from "./Compare";
import { XIcon } from "./icons";
import type { ReportData } from "./types";
import s from "./report.module.css";

export function ReportView({ data, preview }: { data: ReportData; preview: boolean }) {
  const t = useTr();
  const tn = useTrN();
  const toast = useToast();
  const tl = useTrLocale();
  const locale: Locale = tl.startsWith("cs") ? "cs" : "sk";
  const { head, review, days, allDone, doneCount } = data;
  const nf = new Intl.NumberFormat(tl, { maximumFractionDigits: 1 });
  const [repeat, setRepeat] = useState(false);
  const [pct, setPct] = useState<number>(DEFAULT_PROGRESSION);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const insight = (i: ReviewInsight) => {
    switch (i.kind) {
      case "progress":
        return t("tr.rev.insightProgress", { name: i.name, kg: nf.format(i.kg) });
      case "moreReps":
        return t("tr.rev.insightMoreReps", { name: i.name });
      case "fewerSets":
        return t("tr.rev.insightFewerSets", { name: i.name, done: i.done, planned: i.planned });
      case "skipped":
        return tn("tr.rev.insightSkipped", i.times, { name: i.name });
    }
  };

  const stats = (r: PlanReview) => [
    [t("tr.rev.statWorkouts"), String(r.workouts)],
    [t("tr.rev.statPlannedSets"), `${r.plannedSetsDone} / ${r.plannedSets}`],
    [t("tr.rev.statVolume"), `${nf.format(Math.round(r.volumeKg))} kg`],
    [t("tr.rev.statRpe"), r.avgRpe != null ? nf.format(r.avgRpe) : "—"],
  ];

  function create() {
    if (preview) return toast(t("tr.previewNote"));
    setError(null);
    start(async () => {
      const res = await createProgressedPlan(head.id, pct);
      if (res?.error) setError(res.error); // úspech = presmerovanie na nový koncept
    });
  }

  return (
    <div className={s.page}>
      <Link href={`/novy/trener/treningy/${head.id}${preview ? "?preview=1" : ""}`} className={s.back}>
        <Icon name="chevronLeft" size={16} />
        {head.name}
      </Link>
      <header className={s.head}>
        <div>
          <h1 className={s.title}>{t("tr.rev.reviewTitle")}</h1>
          <p className={s.sub}>
            {head.name} · <Link href={`/novy/trener/klienti/${head.clientId}`}>{head.clientName}</Link>
          </p>
        </div>
        <div className={s.headActions}>
          {allDone ? <Badge tone="moss">{t("tr.rev.doneBadge")}</Badge> : <Badge tone="amber">{t("tr.rev.progressBadge", { done: doneCount, total: days.length })}</Badge>}
          <Button variant="secondary" size="sm" onClick={() => (window.location.href = `/api/export/plan/${head.id}/report/pdf`)}>
            <XIcon name="download" size={16} />
            {t("tr.rev.exportPdf")}
          </Button>
        </div>
      </header>

      {review ? (
        <>
          <div className={s.stats}>
            {stats(review).map(([k, v]) => (
              <Card key={k} pad={16}>
                <span className={s.statLabel}>{k}</span>
                <b className={s.statValue}>{v}</b>
              </Card>
            ))}
          </div>
          {(review.records.length > 0 || review.insights.length > 0) && (
            <div className={s.two}>
              {review.records.length > 0 && (
                <Card pad={20}>
                  <h2 className={s.h2}>{t("tr.rev.recordsTitle")}</h2>
                  <ul className={s.list}>
                    {review.records.map((r) => (
                      <li key={r.name}>
                        <span>{t("tr.rev.recordLine", { name: r.name, kg: nf.format(r.kg), reps: r.reps })}</span>
                        {r.kg > r.prevKg && r.prevKg > 0 && <span className={s.gain}>{t("tr.rev.recordGain", { kg: nf.format(r.kg - r.prevKg) })}</span>}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              {review.insights.length > 0 && (
                <Card pad={20}>
                  <h2 className={s.h2}>{t("tr.rev.insightsTitle")}</h2>
                  <ul className={s.list}>
                    {review.insights.map((i, n) => (
                      <li key={n}>{insight(i)}</li>
                    ))}
                  </ul>
                </Card>
              )}
            </div>
          )}
        </>
      ) : (
        <p className={s.err} role="alert">
          {t("tr.rev.reviewError")}
        </p>
      )}

      <section aria-labelledby="days-title" className={s.days}>
        <h2 className={s.h2} id="days-title">
          {t("tr.rev.daysTitle")}
        </h2>
        {days.map((d) => (
          <Card key={d.id} pad={20}>
            <div className={s.dayHead}>
              <h3>{d.name}</h3>
              {d.done ? <Badge tone="moss">{t("tr.b.dayDone", { date: formatCompletedDate(d.done.completedAt, locale) })}</Badge> : <Badge>{tn("tr.list.exercises", d.exerciseCount)}</Badge>}
            </div>
            {d.done ? (
              <>
                {(d.done.rpe != null || d.done.note) && (
                  <p className={s.doneMeta}>
                    {d.done.rpe != null && <span>{t("tr.b.rpe", { rpe: d.done.rpe })}</span>}
                    {d.done.note && <span>{t("tr.b.clientNote", { note: d.done.note })}</span>}
                  </p>
                )}
                <Compare compare={d.done.compare} />
              </>
            ) : (
              <p className={s.muted}>{t("tr.rev.dayNotDone")}</p>
            )}
          </Card>
        ))}
      </section>

      {allDone && (
        <Card pad={20} className={s.repeat}>
          <div>
            <b>{t("tr.rev.repeat")}</b>
            <p className={s.muted}>{t("tr.rev.repeatHint")}</p>
          </div>
          <Button size="sm" onClick={() => setRepeat(true)}>
            {t("tr.rev.repeat")}
          </Button>
        </Card>
      )}

      <Dialog open={repeat} onClose={() => setRepeat(false)} title={t("tr.rev.progressionTitle")} closeLabel={t("tr.close")}>
        <p className={s.muted}>{review && Object.keys(review.ready).length > 0 ? t("tr.rev.progressionIntro") : t("tr.rev.progressionNone")}</p>
        <div className={s.options} role="radiogroup" aria-label={t("tr.rev.progressionAria")}>
          {PROGRESSION_OPTIONS.map((p) => (
            <ChoiceTile key={p} compact selected={pct === p} onSelect={() => setPct(p)} title={t("tr.rev.progressionOption", { pct: nf.format(p) })} />
          ))}
        </div>
        {error && <ErrorText>{error}</ErrorText>}
        <div className={s.actions}>
          <Button variant="ghost" size="sm" onClick={() => setRepeat(false)} disabled={pending}>
            {t("tr.cancel")}
          </Button>
          <Button size="sm" onClick={create} busy={pending}>
            {t("tr.rev.progressionCreate")}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
