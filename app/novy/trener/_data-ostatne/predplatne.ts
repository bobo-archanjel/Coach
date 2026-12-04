import "server-only";
import { unstable_cache } from "next/cache";
import { getStripe, isStripeConfigured } from "@/lib/billing/stripe";
import { VARIANTS, priceIdForVariant, type Variant } from "@/lib/billing/plans";
import { intlLocale, type Locale } from "@/lib/i18n/locales";

/** Ceny z objektov Price v Stripe (cache 1 h). Kópia z app/dashboard/predplatne/page.tsx; chyba = bez ceny. */
const loadPricesCached = unstable_cache(
  async (locale: Locale): Promise<Partial<Record<Variant, string>>> => {
    if (!isStripeConfigured()) return {};
    const stripe = getStripe();
    const out: Partial<Record<Variant, string>> = {};
    await Promise.all(
      VARIANTS.map(async (variant) => {
        const id = priceIdForVariant(variant);
        if (!id) return;
        try {
          const price = await stripe.prices.retrieve(id);
          if (price.unit_amount == null) return;
          out[variant] = new Intl.NumberFormat(intlLocale(locale), { style: "currency", currency: price.currency.toUpperCase() }).format(price.unit_amount / 100);
        } catch (err) {
          console.error("predplatne: prices.retrieve", err instanceof Error ? err.message : err);
        }
      }),
    );
    if (Object.keys(out).length < VARIANTS.filter((v) => priceIdForVariant(v)).length) throw new Error("incomplete prices");
    return out;
  },
  ["novy-billing-stripe-prices"],
  { revalidate: 3600 },
);

export async function loadPrices(locale: Locale): Promise<Partial<Record<Variant, string>>> {
  try {
    return await loadPricesCached(locale);
  } catch {
    return {};
  }
}

export const stripeReady = () => isStripeConfigured();
