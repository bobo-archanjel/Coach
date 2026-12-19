// FitPilot — dopyty so stĺpcami z novšej migrácie, ktorá ešte nemusí byť spustená (migrácie púšťa používateľ ručne).
// Čistý modul bez I/O a bez server-only importov (testy: e2e/stranka-farby.spec.ts). Vzor: dopyt sa skúsi s plným
// zoznamom stĺpcov a pri chybe „stĺpec neexistuje“ sa zopakuje s kratším — appka beží pred migráciou aj po nej.
// POZOR pri zoznamoch, ktoré sa potom ukladajú späť (služby): prázdny výsledok z chyby by ďalšie uloženie zmazalo,
// preto sa NIKDY nevracia [] namiesto dát — volajúci dostane chybu alebo dáta bez nového stĺpca.

export interface DbErrorLike {
  code?: string;
  message?: string;
}

/** Neexistujúci stĺpec: Postgres 42703 (select) / PostgREST PGRST204 (insert, update, upsert — schema cache). */
export function isMissingColumnError(e: DbErrorLike | null | undefined): boolean {
  return e?.code === "42703" || e?.code === "PGRST204";
}

/** Neexistujúca funkcia (RPC): Postgres 42883 / PostgREST PGRST202 (funkcia s touto sadou parametrov v schema cache nie je) — migrácia ešte nebehla. */
export function isMissingFunctionError(e: DbErrorLike | null | undefined): boolean {
  return e?.code === "42883" || e?.code === "PGRST202";
}

/**
 * Spustí dopyt s prvým zoznamom stĺpcov; kým chyba hlási chýbajúci stĺpec, skúša ďalšie (kratšie) zoznamy.
 * `level` = index použitého zoznamu (0 = všetky stĺpce existujú). Iná chyba sa vráti hneď (bez ďalších pokusov).
 */
export async function withColumnFallback<R extends { error: DbErrorLike | null }>(
  columnSets: readonly string[],
  run: (columns: string) => PromiseLike<R>,
): Promise<{ res: R; level: number }> {
  let level = 0;
  let res = await run(columnSets[0]);
  while (res.error && isMissingColumnError(res.error) && level < columnSets.length - 1) {
    level++;
    res = await run(columnSets[level]);
  }
  return { res, level };
}

/** Kópia riadkov bez daných kľúčov (zápis do DB bez stĺpcov, ktoré ešte neexistujú). */
export function omitKeys<T extends Record<string, unknown>>(rows: readonly T[], keys: readonly string[]): Record<string, unknown>[] {
  return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k))));
}
