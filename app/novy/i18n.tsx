"use client";

// Mini i18n pre /novy — texty z messages/<jazyk>/novy.json (ploché kľúče). Menný priestor
// zámerne NIE je zaregistrovaný v messages/index.ts (pôvodná appka ostáva nedotknutá),
// preto vlastný malý provider namiesto next-intl. Parametre `{meno}` sa dosadzujú.

import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import type sk from "@/messages/sk/novy.json";

export type NovyKey = keyof typeof sk;
type Params = Record<string, string | number>;
export type NovyMessages = Record<NovyKey, string>;

export type NovyT = (key: NovyKey, params?: Params) => string;

const Ctx = createContext<NovyMessages | null>(null);

export function NovyI18nProvider({ messages, children }: { messages: NovyMessages; children: ReactNode }) {
  return <Ctx.Provider value={messages}>{children}</Ctx.Provider>;
}

export function useN(): NovyT {
  const messages = useContext(Ctx);
  if (!messages) throw new Error("useN mimo NovyI18nProvider");
  return useCallback<NovyT>(
    (key, params) => {
      const raw = messages[key] ?? key;
      return params ? raw.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? "")) : raw;
    },
    [messages],
  );
}

/** Pomocník pre `useMemo` v komponentoch, ktoré potrebujú viac kľúčov naraz. */
export function useNList(keys: readonly NovyKey[]): string[] {
  const t = useN();
  return useMemo(() => keys.map((k) => t(k)), [keys, t]);
}
