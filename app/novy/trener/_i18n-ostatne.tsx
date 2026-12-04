"use client";

/* Texty oblastí Jedálničky, Recepty, Nastavenia, Predplatné, Výzvy, Záujemcovia, Analytika
   (messages/<jazyk>/novy-trener-ostatne.json, ploché kľúče). Vlastný malý provider podľa app/novy/i18n.tsx.
   Texty, ktoré už existujú v pôvodných menných priestoroch (mealPlans.*, recipes.*, food.*, settings.*…),
   sa berú z next-intl (`useTranslations`) — sem patrí len nové. */

import { createContext, useCallback, useContext, type ReactNode } from "react";
import type sk from "@/messages/sk/novy-trener-ostatne.json";

export type OKey = keyof typeof sk;
export type OMessages = Record<OKey, string>;
export type OT = (key: OKey, params?: Record<string, string | number>) => string;

type Value = { messages: OMessages; preview: boolean };
const Ctx = createContext<Value | null>(null);

export function OstatneProvider({ messages, preview, children }: { messages: OMessages; preview: boolean; children: ReactNode }) {
  return <Ctx.Provider value={{ messages, preview }}>{children}</Ctx.Provider>;
}

export function translateO(messages: OMessages, key: OKey, params?: Record<string, string | number>): string {
  const raw = messages[key] ?? key;
  return params ? raw.replace(/\{(\w+)\}/g, (_, n: string) => String(params[n] ?? "")) : raw;
}

export function useO(): OT {
  const v = useContext(Ctx);
  if (!v) throw new Error("useO mimo OstatneProvider");
  const { messages } = v;
  return useCallback<OT>((key, params) => translateO(messages, key, params), [messages]);
}

/** Dopíše `?preview=1` k odkazom v dev náhľade, nech sa náhľad pri prechode medzi stránkami nestratí. */
export function useHref(): (path: string) => string {
  const v = useContext(Ctx);
  const preview = v?.preview ?? false;
  return useCallback((path: string) => (preview ? `${path}${path.includes("?") ? "&" : "?"}preview=1` : path), [preview]);
}

export function useIsPreview(): boolean {
  return useContext(Ctx)?.preview ?? false;
}
