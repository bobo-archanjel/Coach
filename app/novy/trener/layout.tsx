import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { createClient, getProfile } from "@/lib/supabase/server";
import { getUser } from "../safeUser";
import { needsTermsConsent } from "@/lib/legal/terms";
import { getMyTrainerBilling } from "@/lib/billing/server";
import { TRIAL_WARN_DAYS, type BillingState } from "@/lib/billing/entitlements";
import { intlLocale, type Locale } from "@/lib/i18n/locales";
import { BillingProvider } from "@/app/dashboard/BillingContext";
import { getUserLocale } from "@/lib/i18n/server";
import { TrainerI18nProvider } from "./_i18n";
import { loadTrainerMessages } from "./_i18n-server";
import { TrainerFrame } from "./_ui/TrainerFrame";
import { Banner } from "./_ui/Banner";
import { IS_DEV_PREVIEW, PREVIEW_SHELL } from "./_preview/shell";

/* Spoločný obal trénerskej časti /novy/trener/**.
 *
 * KONTRAKT pre ostatné strany pod týmto layoutom:
 *  - Layout robí auth (neprihlásený → /novy/prihlasenie, klient → /novy/klient, bez súhlasu s podmienkami
 *    → /prihlasenie/suhlas), načíta predplatné a vykreslí TrainerShell (sidebar, spodné záložky, karta tarify).
 *  - Aktívna položka navigácie sa odvodzuje z URL — stránka nemusí posielať nič. Stránka vráti len obsah
 *    (PageHeader + karty); obal sám dáva max. šírku 1120 px a odsadenie.
 *  - Texty: `useTT()` / `getTT()` (viď _i18n.tsx). Stav predplatného v klientských komponentoch: `useBilling()`
 *    z "@/app/dashboard/BillingContext" (BillingProvider je tu zapojený).
 *  - Každá stránka si userId berie sama (getUser) — layout ho nepodáva. Server actions volaj z app/dashboard/**.
 *    Po akcii volaj `router.refresh()` — pôvodné actions revalidujú len /dashboard/**.
 *  - Dev náhľad: bez session a mimo produkcie layout prejde s vymyslenými dátami obalu.
 */

export default async function TrainerLayout({ children }: { children: ReactNode }) {
  // session + jazyk súbežne; preklady spúšťame hneď, awaitujeme až na konci (nič nečaká nadarmo)
  const [
    {
      data: { user },
    },
    locale,
  ] = await Promise.all([getUser(), getUserLocale()]);
  const messagesPromise = loadTrainerMessages(locale);

  let userName = PREVIEW_SHELL.userName;
  let counts: Record<string, number> = PREVIEW_SHELL.counts;
  let plan: { name: string; used: number; limit: number } | undefined = PREVIEW_SHELL.plan;
  let billing: BillingState | null = null;
  let banner: ReactNode = null;

  if (!user) {
    if (!IS_DEV_PREVIEW) redirect("/novy/prihlasenie");
  } else {
    const supabase = await createClient();
    const [{ data: profile }, { count }, trainerBilling, tb] = await Promise.all([
      getProfile(user.id),
      // neprečítané správy od klientov (RLS scopuje na klientov tohto trénera) — rovnaké ako app/dashboard/layout.tsx
      supabase.from("messages").select("id", { count: "exact", head: true }).eq("sender", "client").is("read_at", null),
      getMyTrainerBilling(user.id),
      getTranslations("billing"),
    ]);
    if (profile?.role === "client") redirect("/novy/klient");
    if (profile && needsTermsConsent(profile.terms_version)) redirect("/prihlasenie/suhlas");
    billing = trainerBilling.state;
    userName = profile?.full_name?.trim() || (user.user_metadata?.full_name as string | undefined)?.trim() || "FitPilot";
    counts = { klienti: billing.clientCount, spravy: count ?? 0 };
    plan =
      billing.accessTier && billing.clientLimit !== null
        ? {
            name: billing.accessTier === "starter" ? `${tb("tiers.starter")} ${billing.clientLimit}` : tb(`tiers.${billing.accessTier}`),
            used: billing.clientCount,
            limit: billing.clientLimit,
          }
        : undefined;
    banner = buildBanner(billing, locale, tb);
  }

  const messages = await messagesPromise;
  return (
    <TrainerI18nProvider messages={messages} locale={locale}>
      <BillingProvider state={billing}>
        <TrainerFrame userName={userName} counts={counts} plan={plan}>
          {banner}
          {children}
        </TrainerFrame>
      </BillingProvider>
    </TrainerI18nProvider>
  );
}

/** Pruh predplatného — rovnaké pravidlá ako app/dashboard/BillingBanner.tsx. */
function buildBanner(state: BillingState, locale: Locale, t: Awaited<ReturnType<typeof getTranslations<"billing">>>): ReactNode {
  let tone: "warn" | "alert" | null = null;
  let title = "";
  let text = "";
  if (state.readOnly && state.reason) {
    tone = "alert";
    title = t("banner.title.readOnly");
    text = t(`banner.readOnly.${state.reason}`, { count: state.clientCount, limit: state.clientLimit ?? 0 });
  } else if (state.status === "past_due" && state.graceDaysLeft !== null) {
    tone = "warn";
    title = t("banner.title.pastDue");
    text = t("banner.pastDue", { graceText: t("graceLeft", { days: state.graceDaysLeft }) });
  } else if (state.scheduledChange?.overLimit) {
    const sc = state.scheduledChange;
    tone = "warn";
    title = t("banner.title.scheduledOverLimit");
    text = t("banner.scheduledOverLimit", {
      plan: sc.tier === "starter" && sc.clientLimit !== null ? `${t(`tiers.${sc.tier}`)} ${sc.clientLimit}` : t(`tiers.${sc.tier}`),
      date: new Date(sc.at).toLocaleDateString(intlLocale(locale), { day: "numeric", month: "numeric", year: "numeric" }),
      count: state.clientCount,
      limit: sc.clientLimit ?? 0,
    });
  } else if (state.trialDaysLeft !== null && state.trialDaysLeft <= TRIAL_WARN_DAYS && state.accessTier) {
    tone = "warn";
    title = t("banner.title.trialEnding");
    text = t("banner.trialEnding", { days: state.trialDaysLeft });
  }
  if (!tone) return null;
  return <Banner tone={tone} title={title} text={text} cta={t("banner.cta")} href="/novy/trener/predplatne" />;
}
