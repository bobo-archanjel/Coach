"use client";

import type { ScaledMacros } from "@/lib/meals";
import type { MacroTargetLite } from "../_data-ostatne/types";
import { useO } from "../_i18n-ostatne";
import { Card } from "../../ui";
import b from "./builder.module.css";
import o from "./o.module.css";

function Bar({ value, goal, accent }: { value: number; goal: number | null; accent?: boolean }) {
  const pct = goal && goal > 0 ? Math.min(100, (value / goal) * 100) : 0;
  const over = goal ? value > goal * 1.1 : false;
  return (
    <div className={o.bar} role="progressbar" aria-valuemin={0} aria-valuemax={goal ?? undefined} aria-valuenow={Math.round(value)}>
      <span className={`${o.barFill} ${accent ? "" : o.barMuted} ${over ? o.barOver : ""}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Súčet makier dňa voči cieľu klienta: kcal akcentom, B/S/T tlmene (jeden akcent v grafe). */
export function MacroSummary({ totals, target }: { totals: ScaledMacros; target: MacroTargetLite | null }) {
  const to = useO();
  const rows = [
    { k: "meal.protein", v: totals.proteinG, g: target?.protein ?? null },
    { k: "meal.carbs", v: totals.carbsG, g: target?.carbs ?? null },
    { k: "meal.fat", v: totals.fatG, g: target?.fat ?? null },
  ] as const;
  return (
    <Card>
      <div className={b.kcalBlock}>
        <div className={b.kcalRow}>
          <span className={b.kcalBig}>{totals.kcal}</span>
          <span className={b.kcalOf}>{target ? to("meal.ofKcal", { target: target.kcal }) : "kcal"}</span>
        </div>
        <Bar value={totals.kcal} goal={target?.kcal ?? null} accent />
      </div>
      <div className={b.macroRows}>
        {rows.map((r) => (
          <div key={r.k} className={b.macroRow}>
            <div className={b.macroLine}>
              <span>{to(r.k)}</span>
              <span className={r.g && r.v > r.g * 1.1 ? b.over : undefined}>{r.g ? `${Math.round(r.v)} / ${r.g} g` : `${Math.round(r.v)} g`}</span>
            </div>
            <Bar value={r.v} goal={r.g} />
          </div>
        ))}
      </div>
      {!target && (
        <p className={o.muted} style={{ marginTop: 16 }}>
          {to("meal.noTarget")}
        </p>
      )}
    </Card>
  );
}
