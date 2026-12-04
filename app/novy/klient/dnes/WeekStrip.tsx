"use client";

import { useState, useTransition } from "react";
import type { WeekView, DayCellState } from "@/lib/portal/types";
import type { PortalStreaks } from "@/lib/portal/streak";
import { MIN_VISIBLE_STREAK } from "@/lib/portal/streak";
import { getPortalWeekAction } from "@/app/portal/actions";
import { Button, Card, Icon } from "../../ui";
import { SectionHead } from "../_ui/kui";
import { useK } from "../i18n";
import s from "./dnes.module.css";
import k from "../_ui/kui.module.css";

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export function WeekStrip({ initial, streaks, preview, today }: { initial: WeekView; streaks: PortalStreaks; preview: boolean; today: string }) {
  const t = useK();
  const [week, setWeek] = useState(initial);
  const [sel, setSel] = useState<string | null>(initial.days.find((d) => d.iso === today)?.iso ?? null);
  const [pending, start] = useTransition();

  function go(delta: number) {
    const mon = addDays(week.mondayIso, delta * 7);
    if (preview) return;
    start(async () => {
      const res = await getPortalWeekAction(mon);
      if (res.state === "ok") {
        setWeek(res.week);
        setSel(null);
      }
    });
  }

  const selected = week.days.find((d) => d.iso === sel) ?? null;
  const { training, food } = streaks;
  const need = training.needThisWeek;
  const showT = training.count >= MIN_VISIBLE_STREAK;
  const showF = food.count >= MIN_VISIBLE_STREAK;
  const mark = (st: DayCellState) => st === "done";

  return (
    <Card pad={20}>
      <SectionHead title={t("week.title")} />
      <div className={s.weekNav}>
        <Button variant="ghost" size="sm" iconOnly aria-label={t("week.prev")} onClick={() => go(-1)} disabled={pending || preview}>
          <Icon name="chevronLeft" />
        </Button>
        <span className={s.weekLabel}>{week.rangeLabel}</span>
        <Button variant="ghost" size="sm" iconOnly aria-label={t("week.next")} onClick={() => go(1)} disabled={pending || preview || week.isCurrentWeek}>
          <Icon name="chevronRight" />
        </Button>
      </div>
      <div className={s.days}>
        {week.days.slice(0, 7).map((d) => (
          <button
            key={d.iso}
            type="button"
            className={`${s.day} ${d.state === "today" ? s.dayToday : ""} ${sel === d.iso ? s.daySel : ""}`}
            aria-pressed={sel === d.iso}
            aria-label={`${d.label} ${d.dayNum}${mark(d.state) ? ` – ${t("week.trained")}` : ""}`}
            onClick={() => setSel(sel === d.iso ? null : d.iso)}
          >
            <span>{d.label}</span>
            <span className={s.dayNum}>{d.dayNum}</span>
            <span className={`${s.dayMark} ${mark(d.state) ? s.dayMarkOn : ""}`} />
          </button>
        ))}
      </div>
      {selected && (
        <div className={s.dayDetail}>
          {selected.sessions.length === 0 && selected.events.length === 0 && <span className={k.muted}>{t("week.nothing")}</span>}
          {selected.sessions.map((x, i) => (
            <div key={i}>
              <strong style={{ fontWeight: 500 }}>{x.dayName}</strong>
              {x.planName && <span className={k.muted}> · {x.planName}</span>}
            </div>
          ))}
          {selected.events.map((ev) => (
            <div key={ev.id}>
              <span className={k.num}>{ev.time}</span> {ev.title}
            </div>
          ))}
        </div>
      )}
      {(showT || showF) && (
        <div className={k.pills} style={{ marginTop: 14 }}>
          {showT && <span className={k.pill}>{t("week.streakTraining", { count: training.count })}</span>}
          {showF && <span className={k.pill}>{t("week.streakFood", { count: food.count })}</span>}
        </div>
      )}
      {showT && need > 0 && <p className={k.muted} style={{ marginTop: 8 }}>{training.atRisk ? t("week.hintAtRisk", { count: need }) : t("week.hintMissing", { count: need })}</p>}
    </Card>
  );
}
