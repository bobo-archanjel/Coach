"use client";

import { Badge } from "../../../ui";
import { rowTone, setTones, type CompareExercise, type CompareRow, type CompletedCompare, type SetTone } from "@/lib/workouts/completed";
import { useTr } from "../_i18n";
import s from "./compare.module.css";

const toneCls: Record<SetTone, string> = { below: s.below, met: s.met, above: s.above };

function planned(r: CompareRow) {
  if (!r.planned) return "—";
  const reps = r.planned.reps ?? "";
  return `${reps}${r.planned.loadKg ? ` × ${r.planned.loadKg} kg` : ""}` || "—";
}

function actual(r: CompareRow) {
  if (!r.actual) return "—";
  const parts: string[] = [];
  if (r.actual.reps != null) parts.push(String(r.actual.reps));
  if (r.actual.weight != null) parts.push(`${parts.length ? "× " : ""}${r.actual.weight} kg`);
  if (r.actual.durationS != null) parts.push(`${r.actual.durationS} s`);
  return parts.join(" ") || "—";
}

function Exercise({ ex }: { ex: CompareExercise }) {
  const t = useTr();
  return (
    <section className={s.ex}>
      <header className={s.exHead}>
        <h4 className={s.exName}>{ex.name}</h4>
        {ex.status === "skipped" && <Badge tone="amber">{t("tr.cmp.skipped")}</Badge>}
        {ex.status === "extra" && <Badge>{t("tr.cmp.extra")}</Badge>}
      </header>
      {ex.status !== "skipped" && (
        <table className={s.table}>
          <thead>
            <tr>
              <th>{t("tr.cmp.set")}</th>
              <th>{t("tr.cmp.plan")}</th>
              <th>{t("tr.cmp.actual")}</th>
            </tr>
          </thead>
          <tbody>
            {ex.rows.map((r) => {
              const tone = rowTone(r);
              const tones = setTones(r);
              return (
                <tr key={r.index}>
                  <td>{r.index}</td>
                  <td>{planned(r)}</td>
                  <td className={`${tone ? toneCls[tones.reps ?? tones.weight ?? tone] : ""}`}>{actual(r)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {ex.note && <p className={s.note}>„{ex.note}“</p>}
    </section>
  );
}

/** Plán vs. skutočnosť odcvičeného dňa. */
export function CompareList({ compare }: { compare: CompletedCompare }) {
  const t = useTr();
  if (compare.exercises.length === 0) return <p className={s.empty}>{t("tr.b.dayDoneNoValues")}</p>;
  return (
    <div className={s.list}>
      {compare.exercises.map((ex) => (
        <Exercise key={ex.key} ex={ex} />
      ))}
    </div>
  );
}
