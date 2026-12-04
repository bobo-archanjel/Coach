"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { Badge, Button, Card, PageHeader, Ticks } from "../../ui";
import { createCheckoutSessionAction, createPortalSessionAction, type BillingRedirectState } from "@/app/dashboard/predplatne/actions";
import { TIERS, VARIANT_PLANS, VARIANT_PRICE_EUR, type Tier, type Variant } from "@/lib/billing/plans";
import type { BillingState } from "@/lib/billing/entitlements";
import { intlLocale, type Locale } from "@/lib/i18n/locales";
import { useIsPreview } from "../_i18n-ostatne";
import b from "./billing.module.css";
import o from "./o.module.css";

/* Predplatné trénera — tarifa, skúška, využitie klientov (značky), výber tarify (Stripe Checkout), správa (Portal).
   Prístup sa tu NEUDEĽUJE — to robí až webhook; po návrate z platby stránka pár sekúnd sama načítava stav. */

const FEATURE_KEYS: Record<Tier, string[]> = {
  starter: ["clients", "builder", "overview", "meals", "dashboard", "templates", "challenges", "publicPage"],
  pro: ["clients", "base", "aiGenerators", "aiCoach", "aiSummaries", "reports", "recipes", "challenges"],
  business: ["clients", "base", "branding", "pageTemplates"],
};

const TIER_VARIANTS: Record<Tier, Variant[]> = { starter: ["starter5", "starter10"], pro: ["pro"], business: ["business"] };

function useRedirectAction() {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [redirecting, setRedirecting] = useState(false);
  const run = (action: () => Promise<BillingRedirectState>) =>
    start(async () => {
      setError(null);
      const res = await action();
      if (res.error || !res.url) return setError(res.error);
      setRedirecting(true);
      window.location.assign(res.url);
    });
  return { error, busy: pending || redirecting, run };
}

function ChooseButton({ variant, tierName, switching, disabled }: { variant: Variant; tierName: string; switching: boolean; disabled: boolean }) {
  const t = useTranslations("billing");
  const { error, busy, run } = useRedirectAction();
  return (
    <div>
      <Button block variant="primary" disabled={disabled} busy={busy} onClick={() => run(() => createCheckoutSessionAction(variant))} data-testid={`choose-${variant}`}>
        {busy ? t("redirecting") : t(switching ? "switchTo" : "choose", { tier: tierName })}
      </Button>
      {error && (
        <p className={o.err} role="alert" style={{ marginTop: 8 }}>
          {error}
        </p>
      )}
    </div>
  );
}

function ManageButton() {
  const t = useTranslations("billing");
  const { error, busy, run } = useRedirectAction();
  return (
    <div>
      <Button variant="secondary" busy={busy} onClick={() => run(createPortalSessionAction)} data-testid="manage-subscription">
        {busy ? t("redirecting") : t("manage")}
      </Button>
      {error && (
        <p className={o.err} role="alert" style={{ marginTop: 8 }}>
          {error}
        </p>
      )}
    </div>
  );
}

/** Po návrate z platby (?checkout=success) každé 3 s načíta stav znova (max. ~30 s), kým webhook nedorazí. */
function CheckoutRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    let n = 0;
    const id = window.setInterval(() => {
      n += 1;
      router.refresh();
      if (n >= 10) window.clearInterval(id);
    }, 3000);
    return () => window.clearInterval(id);
  }, [active, router]);
  return null;
}

export function BillingView({ state, prices, stripeReady, checkout }: { state: BillingState; prices: Partial<Record<Variant, string>>; stripeReady: boolean; checkout?: string }) {
  const t = useTranslations("billing");
  const locale = useLocale() as Locale;
  const preview = useIsPreview();
  const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(intlLocale(locale), { day: "numeric", month: "numeric", year: "numeric" }) : "");
  const eur = (v: Variant) => new Intl.NumberFormat(intlLocale(locale), { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(VARIANT_PRICE_EUR[v]);
  const statusKey = state.comped ? "comped" : (state.status ?? "none");
  const planName = (tier: Tier, limit: number | null) => (tier === "starter" && limit !== null ? `${t(`tiers.${tier}`)} ${limit}` : t(`tiers.${tier}`));
  const sc = state.scheduledChange;
  const isPaid = !state.comped && (state.status === "active" || state.status === "trialing" || state.status === "past_due");
  const waiting = checkout === "success" && !isPaid;
  const limitLabel = state.clientLimit === null ? t("usageUnlimited", { count: state.clientCount }) : t("usageValue", { count: state.clientCount, limit: state.clientLimit });

  return (
    <div className={o.page}>
      <PageHeader meta={t("subtitle")} title={t("title")} />
      <CheckoutRefresh active={waiting} />
      {checkout === "success" && (
        <p className={`${o.notice} ${o.noticeOk}`} role="status" data-testid="checkout-success">
          {t("checkoutSuccess")}
        </p>
      )}
      {checkout === "cancel" && (
        <p className={o.notice} role="status">
          {t("checkoutCancel")}
        </p>
      )}
      {!stripeReady && !state.comped && !preview && (
        <p className={`${o.notice} ${o.noticeError}`} role="status">
          {t("stripeMissing")}
        </p>
      )}
      {state.readOnly && state.reason && (
        <p className={`${o.notice} ${o.noticeError}`} role="status">
          <b style={{ fontWeight: 600 }}>{t("readOnlyTitle")}.</b> {t(`banner.readOnly.${state.reason}`, { count: state.clientCount, limit: state.clientLimit ?? 0 })}
        </p>
      )}

      <Card data-testid="billing-summary">
        <h2 className={o.h2} style={{ marginBottom: 16 }}>
          {t("currentPlan")}
        </h2>
        <div className={b.summary}>
          <div className={b.summaryItem}>
            <span className={o.muted}>{t("plan")}</span>
            <span className={b.summaryValue}>{state.tier ? planName(state.tier, state.clientLimit) : "—"}</span>
          </div>
          <div className={b.summaryItem}>
            <span className={o.muted}>{t("statusLabel")}</span>
            <span className={b.summaryValue}>{t(`status.${statusKey}`)}</span>
          </div>
          <div className={b.summaryItem}>
            <span className={o.muted}>{t("usage")}</span>
            <span className={b.summaryValue}>{limitLabel}</span>
            {state.clientLimit ? <Ticks total={state.clientLimit} done={state.clientCount} size="sm" label={limitLabel} /> : null}
          </div>
        </div>
        <div className={o.stack} style={{ marginTop: 16, gap: 8 }}>
          {state.comped && <p className={o.sub}>{t("compedNote")}</p>}
          {state.trialDaysLeft !== null && (
            <p className={o.sub} data-testid="trial-left">
              {t("trialLeft", { days: state.trialDaysLeft })} · {t("trialEnds", { date: fmtDate(state.trialEndsAt) })}
            </p>
          )}
          {state.graceDaysLeft !== null && <p className={o.sub}>{t("graceLeft", { days: state.graceDaysLeft })}</p>}
          {isPaid && state.cancelAtPeriodEnd && state.currentPeriodEnd && <p className={o.sub}>{t("cancelsAt", { date: fmtDate(state.currentPeriodEnd) })}</p>}
          {isPaid && sc && state.tier && <p className={o.sub}>{t("scheduledChange", { current: planName(state.tier, state.clientLimit), date: fmtDate(sc.at), next: planName(sc.tier, sc.clientLimit) })}</p>}
          {isPaid && sc?.overLimit && (
            <p className={o.err} role="status">
              {t("scheduledOverLimit", { plan: planName(sc.tier, sc.clientLimit), date: fmtDate(sc.at), count: state.clientCount, limit: sc.clientLimit ?? 0 })}
            </p>
          )}
          {isPaid && !state.cancelAtPeriodEnd && !sc && state.currentPeriodEnd && <p className={o.sub}>{t("renews", { date: fmtDate(state.currentPeriodEnd) })}</p>}
        </div>
      </Card>

      {!state.comped && (
        <div className={b.tiers}>
          {TIERS.map((tier) => {
            const variants = TIER_VARIANTS[tier];
            const isCurrent = (v: Variant) => isPaid && state.tier === tier && (tier !== "starter" || state.clientLimit === VARIANT_PLANS[v].clientLimit);
            const current = variants.some(isCurrent);
            return (
              <Card key={tier} className={`${b.tier} ${current ? b.tierCurrent : ""}`} data-testid={`tier-${tier}`}>
                <div className={o.cardHead} style={{ marginBottom: 4 }}>
                  <h3 className={o.h2}>{t(`tiers.${tier}`)}</h3>
                  {current && variants.length === 1 && <Badge tone="accent">{t("currentBadge")}</Badge>}
                </div>
                <p className={o.sub}>{t(`tierBlurb.${tier}`)}</p>
                <ul className={b.features}>
                  {FEATURE_KEYS[tier].map((k) => (
                    <li key={k}>
                      <span aria-hidden="true" className={b.tick} />
                      {t(`features.${tier}.${k}` as never)}
                    </li>
                  ))}
                </ul>
                <div className={b.variants}>
                  {variants.map((v) => (
                    <div key={v} className={b.variant} data-testid={`variant-${v}`}>
                      <div className={b.price}>
                        {variants.length > 1 && (
                          <span className={o.muted}>
                            {t("variantClients", { limit: VARIANT_PLANS[v].clientLimit ?? 0 })}
                            {isCurrent(v) && " · " + t("currentBadge")}
                          </span>
                        )}
                        <span className={b.priceValue}>{t("perMonth", { price: prices[v] ?? eur(v) })}</span>
                      </div>
                      {!isCurrent(v) && <ChooseButton variant={v} tierName={planName(tier, VARIANT_PLANS[v].clientLimit)} switching={isPaid} disabled={!stripeReady || preview} />}
                    </div>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {!state.comped && <p className={o.muted}>{t("testPriceNote")}</p>}

      {!state.comped && (isPaid || state.status === "canceled" || state.status === "unpaid") && (
        <Card>
          <h2 className={o.h2} style={{ marginBottom: 4 }}>
            {t("manage")}
          </h2>
          <p className={o.sub} style={{ marginBottom: 16 }}>
            {t("manageHint")}
          </p>
          <ManageButton />
        </Card>
      )}
    </div>
  );
}
