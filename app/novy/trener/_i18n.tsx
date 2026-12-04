"use client";

/* Texty trénerskej časti /novy/trener.
 *
 * Ako pridať vlastné texty (pre ostatných agentov / oblasti):
 *   1. Vytvor messages/sk/novy-trener-<oblast>.json a messages/cs/novy-trener-<oblast>.json
 *      (ploché kľúče, napr. "treningy.title": "Tréningy"; musia mať rovnaké kľúče v oboch jazykoch).
 *   2. Oblasť musí byť v zozname AREAS v `_i18n-server.ts` (tam sú už: treningy, sablony, jedalnicky,
 *      nastavenia, predplatne, vyzvy, zaujemcovia, analytika) — pre iný názov pridaj jeden reťazec.
 *   3. V klientskom komponente: `const t = useTT(); t("treningy.title")`; parametre `{meno}` sa dosadzujú:
 *      `t("klienti.count", { count: 3 })`. Kľúče sú zdieľané v jednom priestore — preto vždy prefix oblasti
 *      (moje kľúče majú prefixy prehlad., klienti., klient., spravy., kalendar., common.).
 *   4. V server komponente: `const t = await getTT()` z `_i18n-server.ts`.
 * Layout (`layout.tsx`) súbory načíta a zlúči sám — žiadna ďalšia registrácia.
 * Chýbajúci kľúč vráti samotný kľúč (viditeľné pri vývoji). Nezávislé od next-intl a od novy.json.
 */

import { createContext, useCallback, useContext, type ReactNode } from "react";

import { translate, type TT, type TrainerMessages } from "./_i18n-core";

export type { TT, TrainerMessages };

type Value = { messages: TrainerMessages; locale: "sk" | "cs" };
const Ctx = createContext<Value | null>(null);

export function TrainerI18nProvider({ messages, locale, children }: { messages: TrainerMessages; locale: "sk" | "cs"; children: ReactNode }) {
  return <Ctx.Provider value={{ messages, locale }}>{children}</Ctx.Provider>;
}

export function useTT(): TT {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTT mimo TrainerI18nProvider");
  const { messages } = v;
  return useCallback<TT>((key, params) => translate(messages, key, params), [messages]);
}

/** Jazyk pre formátovanie dátumov (`Intl`): "sk-SK" / "cs-CZ". */
export function useTrainerLocale(): string {
  const v = useContext(Ctx);
  return v?.locale === "cs" ? "cs-CZ" : "sk-SK";
}
