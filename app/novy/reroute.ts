import { redirect } from "next/navigation";
import { isRedirectError, type RedirectError } from "next/dist/client/components/redirect-error";

/* Pôvodné server akcie po úspechu volajú redirect("/dashboard/…") alebo redirect("/prihlasenie").
 * `rerouted` tú presmerovaciu výnimku zachytí a cieľ preloží na /novy ekvivalent — logika a zápis do
 * databázy ostávajú v pôvodných akciách. Nie je to "use server" súbor (smie exportovať aj nie-async). */

/** [pôvodný prefix, nový prefix] — prvý zhodný vyhráva, zhoda na celý segment (za prefixom nasleduje / ? alebo koniec). */
const MAP: [string, string][] = [
  ["/dashboard/nastavenia?sekcia=zaujemcovia", "/novy/trener/zaujemcovia"],
  ["/dashboard/treningy", "/novy/trener/treningy"],
  ["/dashboard/jedalnicky", "/novy/trener/jedalnicky"],
  ["/dashboard", "/novy/trener"],
  ["/portal", "/novy/klient"],
  ["/prihlasenie", "/novy/prihlasenie"],
];

export function toNovyPath(url: string): string | null {
  for (const [from, to] of MAP) {
    if (url === from) return to;
    if (url.startsWith(from) && "/?".includes(url[from.length])) return to + url.slice(from.length);
  }
  return null;
}

export async function rerouted<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (isRedirectError(e)) {
      // digest: NEXT_REDIRECT;<push|replace>;<url>;<status>;
      const next = toNovyPath((e as RedirectError).digest.split(";")[2] ?? "");
      if (next) redirect(next);
    }
    throw e;
  }
}
