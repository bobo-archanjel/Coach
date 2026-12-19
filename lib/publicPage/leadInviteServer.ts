import "server-only";
import { tryCreateAdminClient } from "@/lib/supabase/admin";
import { isLeadToken } from "@/lib/invite/pending";
import { hashLeadToken } from "./leadInvite";

export interface LeadInviteInfo {
  leadId: string;
  trainerId: string;
}

/**
 * Overí osobný odkaz záujemcu (service role — token je tajný, čítanie len na serveri). `null` = neplatný, expirovaný,
 * už použitý (hash je po spárovaní null) alebo migrácia 0104 ešte nebehla — všetko rovnaká generická odpoveď.
 */
export async function lookupLeadInvite(token: string): Promise<LeadInviteInfo | null> {
  if (!isLeadToken(token)) return null;
  const admin = tryCreateAdminClient();
  if (!admin) return null;
  const { data, error } = await admin
    .from("trainer_leads")
    .select("id, trainer_id, status, invite_expires_at")
    .eq("invite_token_hash", hashLeadToken(token))
    .maybeSingle();
  if (error || !data) return null;
  const row = data as { id: string; trainer_id: string; status: string; invite_expires_at: string | null };
  if (row.status === "client" || !row.invite_expires_at || Date.parse(row.invite_expires_at) <= Date.now()) return null;
  return { leadId: row.id, trainerId: row.trainer_id };
}
