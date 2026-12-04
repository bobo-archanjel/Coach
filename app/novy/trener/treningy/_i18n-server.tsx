import "server-only";
import type { ReactNode } from "react";
import { getUserLocale } from "@/lib/i18n/server";
import { TrProvider, type TrMessages } from "./_i18n";

async function loadMessages(locale: "sk" | "cs"): Promise<TrMessages> {
  const mod = (await import(`@/messages/${locale}/novy-trener-treningy.json`)) as { default: TrMessages };
  return mod.default;
}

/** Obal pre stránky Tréningov a Šablón: načíta texty podľa jazyka a dá ich klientskym komponentom. */
export async function TrScope({ children }: { children: ReactNode }) {
  const locale = await getUserLocale();
  return (
    <TrProvider messages={await loadMessages(locale)} locale={locale}>
      {children}
    </TrProvider>
  );
}

/** Preklad pre server komponenty. */
export async function getTr() {
  const locale = await getUserLocale();
  const messages = await loadMessages(locale);
  const t = (key: string, params?: Record<string, string | number>) => {
    const raw = messages[key] ?? key;
    return params ? raw.replace(/\{(\w+)\}/g, (_, n: string) => String(params[n] ?? "")) : raw;
  };
  return { t, locale, intl: locale === "cs" ? "cs-CZ" : "sk-SK" };
}
