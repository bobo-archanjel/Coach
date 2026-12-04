import { getLocale } from "next-intl/server";
import { requireTrainer } from "../_data-ostatne/auth";
import { loadPrices, stripeReady } from "../_data-ostatne/predplatne";
import { getMyTrainerBilling } from "@/lib/billing/server";
import type { BillingState } from "@/lib/billing/entitlements";
import type { Locale } from "@/lib/i18n/locales";
import { isOstatnePreview } from "../_i18n-ostatne-server";
import { PREVIEW_BILLING, PREVIEW_BILLING_PAID } from "../_preview/predplatne";
import { BillingView } from "../_ui-ostatne/BillingView";
import { Scope } from "../_ui-ostatne/Scope";

/** Predplatné trénera. Dev náhľad: `?preview=1` (skúška), `?preview=1&stav=platene` (platený Starter). */
export default async function PredplatnePage({ searchParams }: { searchParams: Promise<{ checkout?: string; preview?: string; stav?: string }> }) {
  const sp = await searchParams;
  const preview = isOstatnePreview(sp);
  let state: BillingState;
  let prices: Awaited<ReturnType<typeof loadPrices>> = {};
  if (preview) state = sp.stav === "platene" ? PREVIEW_BILLING_PAID : PREVIEW_BILLING;
  else {
    const { user } = await requireTrainer();
    const locale = (await getLocale()) as Locale;
    [{ state }, prices] = await Promise.all([getMyTrainerBilling(user.id), loadPrices(locale)]);
  }
  return (
    <Scope preview={preview}>
      <BillingView state={state} prices={prices} stripeReady={preview ? false : stripeReady()} checkout={sp.checkout} />
    </Scope>
  );
}
