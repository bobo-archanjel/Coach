/**
 * Poznámka k cviku v pláne (builder trénera aj vlastný tréning klienta), napr. „pomaly
 * dole, 3-0-1“ alebo „úzky úchop“. Ukladá sa do `workout_days.exercises[].tempo` —
 * pôvodne pole „Tempo“, premenované bez migrácie (staré hodnoty „3-0-1“ ostávajú platné).
 */
export const EXERCISE_NOTE_MAX = 500;

/**
 * Očistí poznámku k cviku: viac riadkov je povolených (max. 1 prázdny riadok za sebou),
 * riadiace znaky preč, orezané na `EXERCISE_NOTE_MAX`. Prázdna poznámka = `null`.
 */
export function cleanExerciseNote(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const cleaned = v
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, EXERCISE_NOTE_MAX)
    .trim();
  return cleaned || null;
}

/** Poznámka na jeden riadok (PDF bunka): zalomenia riadkov → „ · “. */
export function flattenExerciseNote(v: string | null | undefined): string {
  return (v ?? "").replace(/\s*\n+\s*/g, " · ");
}
