// Nové entry_id pri kopírovaní cvikov do iného plánu (šablóna → klient, odoslanie viacerým klientom).
// Rovnaké entry_id v dvoch plánoch jedného klienta by pomiešalo záznamy tréningov, komentáre
// (exercise_key) aj porovnanie plán/realita — preto každá kópia dostane vlastné.
// Supersérie sa neprepisujú: `superset` je id skupiny v rámci dňa (lib/workouts/superset.ts),
// nie odkaz na entry_id, takže zoskupenie ostáva zachované.
// Čistý modul (bez next/supabase) — testovateľný.

/** Cviky dňa (jsonb) s novými entry_id; všetko ostatné (aj superset) ostáva. Nepolia vráti nezmenené. */
export function withFreshEntryIds(exercises: unknown, makeId: () => string = () => globalThis.crypto.randomUUID()): unknown {
  if (!Array.isArray(exercises)) return exercises;
  return exercises.map((e) =>
    e && typeof e === "object" && !Array.isArray(e) ? { ...(e as Record<string, unknown>), entry_id: makeId() } : e,
  );
}
