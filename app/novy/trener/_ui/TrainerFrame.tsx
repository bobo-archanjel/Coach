"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { TrainerShell, type TrainerNavKey, type TrainerPlanUsage } from "../../ui/shell";

/* Obal TrainerShell pre celú trénerskú časť: aktívna položka sa odvodzuje z URL, takže stránky
   (ani ostatní agenti) nemusia nič posielať. Prehľad žije na /novy/trener (nie /prehlad). */

const HREFS: Record<TrainerNavKey, string> = {
  prehlad: "/novy/trener",
  klienti: "/novy/trener/klienti",
  treningy: "/novy/trener/treningy",
  jedalnicky: "/novy/trener/jedalnicky",
  kalendar: "/novy/trener/kalendar",
  sablony: "/novy/trener/sablony",
  spravy: "/novy/trener/spravy",
  nastavenia: "/novy/trener/nastavenia",
};

/** Oblasti bez vlastnej položky v navigácii patria pod najbližšiu. */
const ALIAS: Record<string, TrainerNavKey> = {
  prehlad: "prehlad",
  analytika: "prehlad",
  zaujemcovia: "klienti",
  vyzvy: "klienti",
  predplatne: "nastavenia",
};

export function activeFromPath(pathname: string): TrainerNavKey {
  const seg = pathname.replace(/^\/novy\/trener\/?/, "").split("/")[0] ?? "";
  if (!seg) return "prehlad";
  if (seg in HREFS) return seg as TrainerNavKey;
  return ALIAS[seg] ?? "prehlad";
}

export function TrainerFrame({
  userName,
  counts,
  plan,
  children,
}: {
  userName: string;
  counts: Partial<Record<TrainerNavKey, number>>;
  plan?: TrainerPlanUsage;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? "/novy/trener";
  return (
    <TrainerShell active={activeFromPath(pathname)} userName={userName} counts={counts} plan={plan} hrefs={HREFS}>
      {children}
    </TrainerShell>
  );
}
