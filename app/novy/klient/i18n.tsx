"use client";

// Mini i18n pre /novy/klient — texty z messages/<jazyk>/novy-klient.json (ploché kľúče).
// Rovnaká myšlienka ako app/novy/i18n.tsx; dodatočne nesie jazyk pre formátovanie dátumov a čísel.

import { createContext, useCallback, useContext, type ReactNode } from "react";
import type sk from "@/messages/sk/novy-klient.json";

export type KKey = keyof typeof sk;
type Params = Record<string, string | number>;
export type KMessages = Record<KKey, string>;
export type KT = (key: KKey, params?: Params) => string;

type Ctx = { messages: KMessages; locale: "sk" | "cs" };
const KCtx = createContext<Ctx | null>(null);

export function KlientI18nProvider({ messages, locale, children }: { messages: KMessages; locale: "sk" | "cs"; children: ReactNode }) {
  return <KCtx.Provider value={{ messages, locale }}>{children}</KCtx.Provider>;
}

export function format(raw: string, params?: Params): string {
  return params ? raw.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? "")) : raw;
}

export function useK(): KT {
  const ctx = useContext(KCtx);
  if (!ctx) throw new Error("useK mimo KlientI18nProvider");
  const { messages } = ctx;
  return useCallback<KT>((key, params) => format(messages[key] ?? key, params), [messages]);
}

/** BCP-47 jazyk na Intl (sk-SK / cs-CZ). */
export function useIntlLocale(): string {
  const ctx = useContext(KCtx);
  return ctx?.locale === "cs" ? "cs-CZ" : "sk-SK";
}
