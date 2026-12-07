/**
 * Strop na jednu požiadavku servera na Supabase. Databáza zruší príkaz sama po ~8 s, no keď je
 * preťažená alebo spadne spojenie, odpoveď nemusí prísť vôbec — bez stropu ostalo tlačidlo na
 * „Ukladám…“ celé minúty (QA 12/2026). Po vypršaní príde bežná chyba a používateľ môže skúsiť znova.
 */
export const SUPABASE_TIMEOUT_MS = 20_000;

export const fetchWithTimeout: typeof fetch = (input, init) => {
  const timeout = AbortSignal.timeout(SUPABASE_TIMEOUT_MS);
  return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
};
