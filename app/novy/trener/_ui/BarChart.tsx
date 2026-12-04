import { cx } from "../../ui";
import s from "./ui.module.css";

export type Bar = { label: string; value: number; /** porovnanie (podkladový stĺpec), napr. minulý týždeň */ compare?: number; today?: boolean };

/** Najbližšia „pekná“ horná hranica osi (4, 8, 12, 16, 20, 40 …; dieliky osi vychádzajú celé). */
function niceMax(max: number): number {
  if (max <= 16) return Math.max(4, Math.ceil(max / 4) * 4);
  return Math.ceil(max / 20) * 20;
}

/**
 * Stĺpcový graf porovnania (jedna séria + podkladové porovnanie, dnes v akcente). Čistý HTML/CSS,
 * rastie s kontajnerom — popisky ostávajú čitateľné aj na mobile. Server komponent.
 */
export function BarChart({ bars, ariaLabel, legend }: { bars: Bar[]; ariaLabel: string; legend: { today: string; done: string; compare: string } }) {
  const top = niceMax(Math.max(1, ...bars.map((b) => Math.max(b.value, b.compare ?? 0))));
  const ticks = [top, (top * 3) / 4, top / 2, top / 4, 0].map((v) => Math.round(v * 10) / 10);
  return (
    <div>
      <div className={s.bars} role="img" aria-label={ariaLabel}>
        <div className={s.barsY} aria-hidden="true">
          {ticks.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
        <div className={s.barsPlot}>
          <div className={s.barsGrid} aria-hidden="true">
            {ticks.map((t) => (
              <i key={t} />
            ))}
          </div>
          {bars.map((b) => (
            <div key={b.label} className={s.barCol} title={`${b.label}: ${b.value}${b.compare !== undefined ? ` / ${b.compare}` : ""}`}>
              <div className={s.barTrack}>
                {b.compare !== undefined && <span className={s.barCompare} style={{ height: `${(b.compare / top) * 100}%` }} />}
                {b.value > 0 && <span className={cx(s.barValue, b.today && s.barToday)} style={{ height: `${(b.value / top) * 100}%` }} />}
              </div>
              <span className={cx(s.barLabel, b.today && s.barLabelOn)}>{b.label}</span>
            </div>
          ))}
        </div>
      </div>
      <div className={s.legend}>
        <span>
          <i className={s.swatch} style={{ background: "var(--accent)" }} />
          {legend.today}
        </span>
        <span>
          <i className={s.swatch} style={{ background: "var(--text-3)", opacity: 0.7 }} />
          {legend.done}
        </span>
        <span>
          <i className={s.swatch} style={{ background: "var(--raised)" }} />
          {legend.compare}
        </span>
      </div>
    </div>
  );
}
