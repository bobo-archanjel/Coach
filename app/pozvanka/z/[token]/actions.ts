"use server";

// Spárovanie záujemcu s trénerom cez osobný odkaz (claim_lead_invite, 0104). Token ide z adresy stránky (kliknutie
// „Pripojiť sa“ je explicitný súhlas klienta), tvar sa overuje tu aj v DB; RPC páruje len prihláseného klienta so sebou
// samým, má rate limit a generickú chybu bez enumerácie (rovnaké pravidlá ako claim_invite, 0077).

import { getTranslations } from "next-intl/server";
import { createClient, getUser } from "@/lib/supabase/server";
import { isClaimSuccess, isLeadToken, mapClaimInviteResult, type ClaimInviteCode } from "@/lib/invite/pending";
import type { ClaimInviteState } from "@/app/portal/inviteActions";

const ERROR_KEY: Record<Exclude<ClaimInviteCode, "paired" | "already_paired">, string> = {
  already_has_trainer: "alreadyHasTrainer",
  trainer_unavailable: "trainerUnavailable",
  invalid_invite: "invalidInvite",
  rate_limited: "rateLimited",
  not_a_client: "notAClient",
  not_signed_in: "notSignedIn",
  failed: "failed",
};

export async function claimLeadInviteAction(token: string): Promise<ClaimInviteState> {
  const t = await getTranslations("branding.invitePairing");
  const fail = (code: ClaimInviteCode): ClaimInviteState => ({
    ok: false,
    code,
    message: (t as unknown as (k: string) => string)(`errors.${ERROR_KEY[code as keyof typeof ERROR_KEY]}`),
  });
  if (!isLeadToken(token)) return fail("invalid_invite");
  const {
    data: { user },
  } = await getUser();
  if (!user) return fail("not_signed_in");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("claim_lead_invite", { p_token: token });
  if (error) console.error("claimLeadInviteAction:", error.message);
  const code = mapClaimInviteResult(data, error?.message);
  if (isClaimSuccess(code)) {
    // bez revalidatePath a bez mazania cookie (obe prekreslia stránku): prekreslenie tejto stránky by už ukázalo „neplatná pozvánka“ (token sa po spárovaní zneplatní) —
    // úspech sa ukáže v komponente; portál a dashboard sú dynamické (cookies), Next ich cachuje s časom 0
    return { ok: true, code, message: t("success") };
  }
  return fail(code);
}
