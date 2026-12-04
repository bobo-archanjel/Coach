import "server-only";
import { cache } from "react";
import { getUserLocale } from "@/lib/i18n/server";
import sk from "@/messages/sk/novy-trener-ostatne.json";
import cs from "@/messages/cs/novy-trener-ostatne.json";
import { translateO, type OMessages, type OT } from "./_i18n-ostatne";

const ALL: Record<"sk" | "cs", OMessages> = { sk, cs };

export const loadOstatneMessages = cache(async (): Promise<{ messages: OMessages; locale: "sk" | "cs" }> => {
  const locale = (await getUserLocale()) as "sk" | "cs";
  return { messages: ALL[locale] ?? ALL.sk, locale };
});

/** Preklad pre server komponenty (rovnaký priestor kľúčov ako `useO`). */
export async function getO(): Promise<{ t: OT; locale: "sk" | "cs"; intl: string }> {
  const { messages, locale } = await loadOstatneMessages();
  return { t: (key, params) => translateO(messages, key, params), locale, intl: locale === "cs" ? "cs-CZ" : "sk-SK" };
}

/** Dev náhľad: `?preview=1` a nie produkcia — stránka nesiaha na DB ani session. */
export function isOstatnePreview(sp: { preview?: string | string[] } | undefined): boolean {
  return process.env.NODE_ENV !== "production" && sp?.preview === "1";
}
