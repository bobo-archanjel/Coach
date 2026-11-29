/** Rímske číslo 1-39 (poradie služby v „Obsahu“); väčšie čísla ostanú arabské. */
export function roman(n: number): string {
  if (n < 1 || n > 39) return String(n);
  const map: [number, string][] = [
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let out = "";
  let rest = n;
  for (const [v, s] of map) {
    while (rest >= v) {
      out += s;
      rest -= v;
    }
  }
  return out;
}
