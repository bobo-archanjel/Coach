// i18n-ignore-file: DEV náhľad (vymyslené dáta)
import { computeBilling, type BillingState } from "@/lib/billing/entitlements";

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

/** Skúšobná doba Pro (zostáva 9 dní), 7 klientov. */
export const PREVIEW_BILLING: BillingState = computeBilling(
  {
    trainer_id: "preview",
    stripe_customer_id: null,
    stripe_subscription_id: null,
    tier: "pro",
    status: "app_trial",
    trial_ends_at: inDays(9),
    current_period_end: null,
    cancel_at_period_end: false,
    past_due_since: null,
    comped: false,
    client_limit: null,
    scheduled_tier: null,
    scheduled_client_limit: null,
    scheduled_change_at: null,
  },
  7,
);

/** Platený Starter 10 s naplánovaným prechodom na Starter 5. */
export const PREVIEW_BILLING_PAID: BillingState = computeBilling(
  {
    trainer_id: "preview",
    stripe_customer_id: "cus_x",
    stripe_subscription_id: "sub_x",
    tier: "starter",
    status: "active",
    trial_ends_at: null,
    current_period_end: inDays(18),
    cancel_at_period_end: false,
    past_due_since: null,
    comped: false,
    client_limit: 10,
    scheduled_tier: "starter",
    scheduled_client_limit: 5,
    scheduled_change_at: inDays(18),
  },
  7,
);
