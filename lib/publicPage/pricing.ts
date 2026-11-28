// FitPilot — cenník verejnej stránky (variant služieb „pricing“, šablóna Klasik). Čistý modul bez importov servera
// (testy: e2e/stranka-sablony.spec.ts). Cena aj popis sú voľný text trénera — nič sa neprepočítava ani neprekladá,
// texty sa len rozdelia na časti, ktoré šablóna ukáže rôzne veľké / ako zoznam bodov.

/** Cena s veľkou „sumou“ a menšou jednotkou za PRVOU lomkou: „35 € / hodina“ → { amount: „35 €“, per: „/ hodina“ }.
 *  Bez lomky, s lomkou na začiatku / na konci alebo v zlomku medzi číslicami („1/2 hodiny“) ostane celá cena v `amount`. */
export function splitPrice(text: string): { amount: string; per: string } {
  const t = text.trim();
  const i = t.indexOf("/");
  if (i <= 0) return { amount: t, per: "" };
  const amount = t.slice(0, i).trimEnd();
  const per = t.slice(i).trim();
  const fraction = /\d$/.test(amount) && /^\/\d/.test(per);
  if (!amount || per.length < 2 || fraction) return { amount: t, per: "" };
  return { amount, per };
}

/** Odrážka, ktorú tréner napíše sám na začiatok riadku (šablóna kreslí vlastnú fajku). Pomlčka / hviezdička len
 *  s medzerou za ňou — „-20 % na prvý mesiac“ ostane celé. Číslovanie sa nemení („2.5 kg“ by sa pokazilo). */
const BULLET = /^(?:[•·✓✔]︎?\s*|[-–—*]\s+)/u;

/** Body popisu služby: 2 a viac neprázdnych riadkov → zoznam bodov (bez vlastných odrážok), inak null (krátky odsek). */
export function descriptionPoints(text: string): string[] | null {
  const lines = text
    .split("\n")
    .map((l) => l.trim().replace(BULLET, ""))
    .filter(Boolean);
  return lines.length >= 2 ? lines : null;
}
