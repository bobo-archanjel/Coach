import { getTranslations } from "next-intl/server";
import { getPortalNutrition } from "@/lib/portal/data";
import { previewResult, PREVIEW_STAPLES } from "@/app/portal/strava/preview";
import { NutritionSection } from "@/app/portal/strava/NutritionSection";
import { RetryButton } from "@/app/portal/RetryButton";
import { AlertIcon, Notice } from "../Notice";

/* /portal/strava — makro cieľ, aktívny jedálniček (od trénera alebo vlastný) a builder
   vlastného jedálnička (NutritionSection, getPortalNutrition). */

export default async function StravaPage({ searchParams }: { searchParams: Promise<{ preview?: string; plan?: string }> }) {
  const { preview, plan } = await searchParams;
  const previewData = preview ? previewResult(preview) : null;
  const [result, tp, t] = await Promise.all([
    previewData ?? getPortalNutrition(plan),
    getTranslations("portal"),
    getTranslations("portal.nutrition"),
  ]);

  if (result.state === "error") {
    return (
      <Notice icon={<AlertIcon />} title={t("loadFailed")} tone="alert" action={<RetryButton />}>
        {tp("retryLater")}
      </Notice>
    );
  }
  // getPortalNutrition už „unlinked“ nevracia (vlastný jedálniček si klient vytvorí aj bez
  // trénera) — typ ho pozná kvôli spätnej kompatibilite
  if (result.state === "unlinked") return null;

  // hlavičku „Jedálniček“ vykresľuje NutritionSection — v builderi ju skryje
  return <NutritionSection data={result.data} initialStaples={previewData ? PREVIEW_STAPLES : undefined} />;
}
