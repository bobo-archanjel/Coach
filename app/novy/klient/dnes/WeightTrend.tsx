"use client";

import type { BodyMetricEntry } from "@/lib/dashboard/bodyMetrics";
import { useIntlLocale, useK } from "../i18n";
import s from "./dnes.module.css";

/** Trend váhy = jedna čiara v jednej farbe, tlmená mriežka a popisky, bez výplne. */
export function WeightTrend({ history }: { history: BodyMetricEntry[] }) {
  const t = useK();
  const locale = useIntlLocale();
  const pts = history.filter((h) => h.weightKg != null).slice(-30).map((h) => ({ d: h.measuredOn, v: h.weightKg as number }));
  if (pts.length < 2) return <p style={{ fontSize: 14, color: "var(--text-3)", marginTop: 12 }}>{t("body.trendEmpty")}</p>;

  const W = 320;
  const H = 120;
  const padL = 30;
  const padB = 20;
  const vs = pts.map((p) => p.v);
  let lo = Math.min(...vs);
  let hi = Math.max(...vs);
  if (hi - lo < 1) {
    lo -= 0.5;
    hi += 0.5;
  }
  const pad = (hi - lo) * 0.15;
  lo -= pad;
  hi += pad;
  const x = (i: number) => padL + (i / (pts.length - 1)) * (W - padL - 4);
  const y = (v: number) => 6 + (1 - (v - lo) / (hi - lo)) * (H - padB - 6);
  const path = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ");
  const fmt = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 1 });
  const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "numeric", timeZone: "UTC" });
  const last = pts[pts.length - 1];
  const first = pts[0];
  const delta = last.v - first.v;
  return (
    <div className={s.chartWrap}>
      <p style={{ fontSize: 14, color: "var(--text-2)", marginBottom: 6, fontVariantNumeric: "tabular-nums" }}>
        {t("body.trendSummary", { last: fmt(last.v), delta: `${delta > 0 ? "+" : ""}${fmt(delta)}`, from: day(first.d) })}
      </p>
      <svg className={s.chart} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("body.trendAria", { last: fmt(last.v) })}>
        {[hi, (hi + lo) / 2, lo].map((v, i) => (
          <g key={i}>
            <line className={s.grid} x1={padL} x2={W - 4} y1={y(v)} y2={y(v)} />
            <text className={s.chartLabel} x={padL - 6} y={y(v) + 4} textAnchor="end">
              {fmt(v)}
            </text>
          </g>
        ))}
        <path className={s.line} d={path} />
        <circle className={s.dot} cx={x(pts.length - 1)} cy={y(last.v)} r={3.5} />
        <text className={s.chartLabel} x={padL} y={H - 4}>
          {day(first.d)}
        </text>
        <text className={s.chartLabel} x={W - 4} y={H - 4} textAnchor="end">
          {day(last.d)}
        </text>
      </svg>
    </div>
  );
}
