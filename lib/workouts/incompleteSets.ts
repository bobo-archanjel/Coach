// Pravidlo „neúplná séria“ — séria, pri ktorej klient nezapísal, koľko naozaj spravil
// (chýbajú opakovania / sekundy, alebo pri cviku s vybavením váha). Také série kazia
// štatistiku, preto ich klient pred ukončením tréningu musí doplniť alebo odstrániť.
// Čistá logika bez next/supabase importov — používa ju formulár (LogWorkoutButton,
// LoggedWorkoutEditor) aj e2e/unit test.
import { parseReps, parseWeight, type SetDraftRow } from "./setInput";

/** Vybavenie (exercises.equipment), pri ktorom sa váha očakáva. Ostatné (body only, bands,
 *  exercise ball, foam roll, other, NULL) a cviky mimo knižnice majú váhu nepovinnú. */
export const WEIGHTED_EQUIPMENT: readonly string[] = [
  "barbell",
  "dumbbell",
  "kettlebells",
  "e-z curl bar",
  "machine",
  "cable",
  "medicine ball",
];

export function isWeightedEquipment(equipment: string | null | undefined): boolean {
  return equipment != null && WEIGHTED_EQUIPMENT.includes(equipment.trim().toLowerCase());
}

export interface SetGap {
  /** chýbajú opakovania (cvik na čas: sekundy) */
  missingReps: boolean;
  /** chýba váha pri cviku „s váhou“ */
  missingWeight: boolean;
  /** riadok je úplne prázdny (dá sa hromadne odstrániť) */
  empty: boolean;
}

/** Čo v sérii chýba; hodnota 0 je platná (vyplnená). Neplatný text (preklep) sa tu nepočíta — rieši ho showInvalid. */
export function setGap(row: SetDraftRow, weighted: boolean): SetGap {
  const reps = parseReps(row.reps);
  const weight = parseWeight(row.weight);
  const missingReps = reps.value === null && !reps.error;
  const missingWeight = weighted && weight.value === null && !weight.error;
  return {
    missingReps,
    missingWeight,
    empty: reps.value === null && !reps.error && weight.value === null && !weight.error,
  };
}

export function isSetIncomplete(row: SetDraftRow, weighted: boolean): boolean {
  const g = setGap(row, weighted);
  return g.missingReps || g.missingWeight;
}

export interface IncompleteSet extends SetGap {
  exIdx: number;
  rowIdx: number;
}

/**
 * Všetky neúplné série formulára (v poradí indexov cvikov). `exercises[i].weighted` = cvik s váhou.
 * `ignoreEmptyFor` = indexy cvikov, ktorých úplne prázdne riadky sa nepočítajú (Upraviť hodnoty:
 * cvik, ktorý klient pôvodne nezapísal, dostane len prázdne riadky podľa plánu).
 */
export function findIncompleteSets(
  exercises: { weighted?: boolean }[],
  rows: Record<number, SetDraftRow[]>,
  opts: { ignoreEmptyFor?: ReadonlySet<number> } = {},
): IncompleteSet[] {
  const out: IncompleteSet[] = [];
  exercises.forEach((ex, exIdx) => {
    (rows[exIdx] ?? []).forEach((row, rowIdx) => {
      const gap = setGap(row, ex.weighted === true);
      if (!gap.missingReps && !gap.missingWeight) return;
      if (gap.empty && opts.ignoreEmptyFor?.has(exIdx)) return;
      out.push({ exIdx, rowIdx, ...gap });
    });
  });
  return out;
}

/** Odstráni LEN úplne prázdne neúplné riadky; čiastočne vyplnené nechá. */
export function removeEmptyIncomplete(
  rows: Record<number, SetDraftRow[]>,
  incomplete: IncompleteSet[],
): Record<number, SetDraftRow[]> {
  const drop = new Set(incomplete.filter((s) => s.empty).map((s) => `${s.exIdx}:${s.rowIdx}`));
  return Object.fromEntries(
    Object.entries(rows).map(([k, list]) => [k, list.filter((_, i) => !drop.has(`${k}:${i}`))]),
  );
}
