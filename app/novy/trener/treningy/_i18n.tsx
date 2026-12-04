"use client";

/* Texty Tréningov a Šablón trénera (/novy/trener/treningy, /novy/trener/sablony) z messages/<jazyk>/novy-trener-treningy.json
 * (ploché kľúče s prefixom `tr.`). Vlastný malý provider ako app/novy/i18n.tsx — nezávislý od next-intl.
 * `t(key, {meno})` dosadí parametre, `tn(key, počet, params)` vyberie tvar množného čísla
 * (kľúč.one / .few / .other / .zero podľa Intl.PluralRules; `{count}` sa dosadí samo). */

import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";

export type TrMessages = Record<string, string>;
type Params = Record<string, string | number>;
export type Tr = (key: string, params?: Params) => string;
export type TrN = (key: string, count: number, params?: Params) => string;

const Ctx = createContext<{ messages: TrMessages; locale: "sk" | "cs" } | null>(null);

export function TrProvider({ messages, locale, children }: { messages: TrMessages; locale: "sk" | "cs"; children: ReactNode }) {
  const value = useMemo(() => ({ messages, locale }), [messages, locale]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function fill(raw: string, params?: Params) {
  return params ? raw.replace(/\{(\w+)\}/g, (_, n: string) => String(params[n] ?? "")) : raw;
}

export function useTr(): Tr {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTr mimo TrProvider");
  const { messages } = v;
  return useCallback<Tr>((key, params) => fill(messages[key] ?? key, params), [messages]);
}

export function useTrN(): TrN {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTrN mimo TrProvider");
  const { messages, locale } = v;
  return useCallback<TrN>(
    (key, count, params) => {
      const rules = new Intl.PluralRules(locale === "cs" ? "cs-CZ" : "sk-SK");
      const raw = (count === 0 ? messages[`${key}.zero`] : undefined) ?? messages[`${key}.${rules.select(count)}`] ?? messages[`${key}.other`] ?? key;
      return fill(raw, { count, ...params });
    },
    [messages, locale],
  );
}

/** Jazyk pre `Intl` ("sk-SK" / "cs-CZ"). */
export function useTrLocale(): string {
  const v = useContext(Ctx);
  return v?.locale === "cs" ? "cs-CZ" : "sk-SK";
}
