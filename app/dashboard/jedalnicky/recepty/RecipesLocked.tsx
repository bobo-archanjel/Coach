"use client";

import { useTranslations } from "next-intl";
import { LockedNotice } from "@/app/dashboard/LockedFeature";
import { minTierFor } from "@/lib/billing/plans";
import { useBilling } from "@/app/dashboard/BillingContext";

/** Starter (alebo read-only účet): sekcia Recepty je zamknutá, odkaz na Predplatné (server odmietne zápisy aj tak). */
export function RecipesLocked() {
  const t = useTranslations("recipes.locked");
  const tb = useTranslations("billing");
  const billing = useBilling();
  const tier = tb(`tiers.${minTierFor("recipes")}`);
  return (
    <LockedNotice
      testId="feature-locked"
      feature="recipes"
      title={billing.readOnly ? t("readOnly") : t("title", { tier })}
      text={billing.readOnly ? undefined : t("text", { tier })}
      linkLabel={tb("lock.upgrade")}
    />
  );
}

/** Obal sekcie: tarifa s receptami (Pro, Business) vykreslí obsah, inak zamknutá karta. */
export function RecipesGate({ children }: { children: React.ReactNode }) {
  const billing = useBilling();
  if (billing.features.recipes) return <>{children}</>;
  return <RecipesLocked />;
}
