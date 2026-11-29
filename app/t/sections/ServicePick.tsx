"use client";

import type { AnchorHTMLAttributes, ReactNode } from "react";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";

/* Odkaz „Mám záujem“ pri službe: vedie na formulár (#kontakt) a pošle udalosť `fp:pick-service` s názvom služby —
   formulár (app/t/LeadForm.tsx) ju vyberie v poli „Ktorá služba ťa zaujíma?“. Bez JavaScriptu ostáva obyčajný odkaz
   na kotvu. Vzhľad (trieda, obsah) určuje variant sekcie služieb, ktorý ho používa. */

export const PICK_SERVICE_EVENT = "fp:pick-service";

export function ServicePick({
  name,
  className,
  children,
  ...rest
}: { name: string; className?: string; children: ReactNode } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "onClick" | "className" | "children">) {
  return (
    <a {...rest} href={`#${SECTION_ANCHOR.contact}`} className={className} onClick={() => window.dispatchEvent(new CustomEvent<string>(PICK_SERVICE_EVENT, { detail: name }))}>
      {children}
    </a>
  );
}
