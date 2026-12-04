"use client";

import { PageHeader, StickyGlass } from "../../ui";
import { SegLinks } from "../_ui/kui";
import { useK } from "../i18n";

/** Hlavička Stravy s prepínačom: jedálniček / denník / recepty. */
export function StravaHead({ active }: { active: "plan" | "dennik" | "recepty" }) {
  const t = useK();
  // display: contents — hlavička a prepínač sú priamo v toku stránky, inak by sa nemohli prilepiť
  return (
    <div style={{ display: "contents" }}>
      <PageHeader title={t("nav.food")} />
      <StickyGlass style={{ marginTop: -8 }}>
      <SegLinks
        label={t("food.sections")}
        active={active}
        items={[
          { key: "plan", href: "/novy/klient/strava", label: t("food.plan") },
          { key: "dennik", href: "/novy/klient/strava/dennik", label: t("food.diary") },
          { key: "recepty", href: "/novy/klient/strava/recepty", label: t("food.recipes") },
        ]}
      />
      </StickyGlass>
    </div>
  );
}
