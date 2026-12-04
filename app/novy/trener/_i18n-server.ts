import "server-only";
import { cache } from "react";
import { getUserLocale } from "@/lib/i18n/server";
import { translate, type TT, type TrainerMessages } from "./_i18n-core";

/** Oblasti textov: "" = messages/<jazyk>/novy-trener.json, inak novy-trener-<oblast>.json. Súbor, ktorý
    neexistuje, sa preskočí. Nová oblasť = pridaj reťazec sem (viď komentár v _i18n.tsx). */
const AREAS = ["", "-treningy", "-sablony", "-jedalnicky", "-nastavenia", "-predplatne", "-vyzvy", "-zaujemcovia", "-analytika"];

export const loadTrainerMessages = cache(async (locale: "sk" | "cs"): Promise<TrainerMessages> => {
  // súbory sa načítavajú súbežne, zlučujú sa v poradí oblastí
  const parts = await Promise.all(
    AREAS.map((area) =>
      import(`@/messages/${locale}/novy-trener${area}.json`).then(
        (mod: { default: TrainerMessages }) => mod.default,
        () => null, // oblasť zatiaľ nemá súbor
      ),
    ),
  );
  const merged: TrainerMessages = {};
  for (const part of parts) if (part) Object.assign(merged, part);
  return merged;
});

/** Preklad pre server komponenty (ten istý priestor kľúčov ako `useTT`). */
export async function getTT(): Promise<{ t: TT; locale: "sk" | "cs"; intl: string }> {
  const locale = await getUserLocale();
  const messages = await loadTrainerMessages(locale);
  return { t: (key, params) => translate(messages, key, params), locale, intl: locale === "cs" ? "cs-CZ" : "sk-SK" };
}
