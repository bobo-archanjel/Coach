"use server";

// Záujemcovia z verejnej stránky: stav, poznámky, pozvánka e-mailom, zmazanie (GDPR).
// Server action je verejný endpoint, takže TU sa overuje všetko: session, rola tréner, trainerBlock
// (read-only účet nič nemení — zmazať záujemcu smie vždy), formát id, povolené prechody stavov a pri pozvánke
// rovnaké limity ako pozvánka v Nastaveniach (reserve_mail_send v sendInviteEmail). Dáta čítajú a menia sa
// cez RLS vlastného trénera (0083), takže cudzí záujemca sa nedá zasiahnuť ani s uhádnutým id.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { createClient, getProfile } from "@/lib/supabase/server";
import { tryCreateAdminClient } from "@/lib/supabase/admin";
import { getMyTrainerBilling, trainerAddClientBlock, trainerBlock } from "@/lib/billing/server";
import { allowWithinWindow } from "@/lib/rateLimitMemory";
import { dbErr } from "@/lib/dbError";
import { charLength, cleanMultiline } from "@/lib/branding/validation";
import { mailConfigured } from "@/lib/mail/config";
import { sendInviteEmail, type InviteErrorCode } from "@/lib/mail/invite";
import { cleanRecipientName } from "@/lib/mail/sanitize";
import { isMissingColumnError, withColumnFallback } from "@/lib/columnFallback";
import { hashLeadToken, leadInviteExpiry, leadInvitePath, newLeadToken } from "@/lib/publicPage/leadInvite";
import { LEAD_LIMITS_TEXT, canAddLeadAsClient, canInviteLead, canSetStatus, isLeadStatus, statusAfterInvite, type LeadStatus } from "@/lib/publicPage/leads";

export interface LeadActionResult {
  error: string | null;
  /** id klienta vytvoreného akciou „Pridať ako klienta“ */
  clientId?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function requireTrainer(allowReadOnly = false): Promise<{ userId: string; email: string | null; fullName: string } | { error: string }> {
  const t = await getTranslations("publicPage.leads.errors");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: t("notSignedIn") };
  const { data: profile } = await getProfile(user.id);
  if (profile?.role !== "trainer") return { error: t("notTrainer") };
  const blocked = await trainerBlock({ allowReadOnly });
  if (blocked) return { error: blocked };
  return { userId: user.id, email: user.email ?? null, fullName: (profile.full_name as string | null) ?? "" };
}

function refresh(id?: string) {
  revalidatePath("/dashboard/zaujemcovia");
  if (id) revalidatePath(`/dashboard/zaujemcovia/${id}`);
  revalidatePath("/dashboard");
}

export async function setLeadStatusAction(id: string, status: string): Promise<LeadActionResult> {
  const t = await getTranslations("publicPage.leads.errors");
  const guard = await requireTrainer();
  if ("error" in guard) return { error: guard.error };
  if (!UUID.test(id)) return { error: t("notFound") };
  if (!isLeadStatus(status)) return { error: t("invalidStatus") };

  const supabase = await createClient();
  const { data: lead, error: readErr } = await supabase.from("trainer_leads").select("status").eq("id", id).eq("trainer_id", guard.userId).maybeSingle();
  if (readErr) return { error: await dbErr(readErr, "actions") };
  if (!lead) return { error: t("notFound") };
  if (!canSetStatus(lead.status as LeadStatus, status)) return { error: t("invalidStatus") };

  const { error } = await supabase
    .from("trainer_leads")
    .update({ status, status_changed_at: new Date().toISOString() })
    .eq("id", id)
    .eq("trainer_id", guard.userId);
  if (error) return { error: await dbErr(error, "actions") };
  refresh(id);
  return { error: null };
}

export async function saveLeadNotesAction(id: string, notes: string): Promise<LeadActionResult> {
  const t = await getTranslations("publicPage.leads.errors");
  const guard = await requireTrainer();
  if ("error" in guard) return { error: guard.error };
  if (!UUID.test(id)) return { error: t("notFound") };
  const clean = cleanMultiline(notes);
  if (charLength(clean) > LEAD_LIMITS_TEXT.notesMax) return { error: t("notesTooLong") };
  const supabase = await createClient();
  const { data, error } = await supabase.from("trainer_leads").update({ notes: clean }).eq("id", id).eq("trainer_id", guard.userId).select("id");
  if (error) return { error: await dbErr(error, "actions") };
  if (!data || data.length === 0) return { error: t("notFound") };
  refresh(id);
  return { error: null };
}

const INVITE_ERROR_KEY: Record<InviteErrorCode, string> = {
  notConfigured: "mailNotConfigured",
  invalidEmail: "invalidEmail",
  invalidName: "invalidName",
  cooldown: "cooldown",
  hourLimit: "hourLimit",
  dayLimit: "dayLimit",
  globalLimit: "globalLimit",
  sendFailed: "sendFailed",
  unavailable: "unavailable",
};

/**
 * „Poslať pozvánku“ jedným klikom: pošle e-mail s OSOBNÝM odkazom /pozvanka/z/<token> (všetky tarify; značka len pri Business),
 * po registrácii sa záujemca jedným klikom pripojí k trénerovi (claim_lead_invite, 0104) a stav záujemcu sa zmení na „klient“.
 * Token (256 bitov) sa ukladá len ako sha256 hash, platí 30 dní; nová pozvánka starý odkaz zneplatní. Limity, odhlásenia a
 * cooldown sú rovnaké ako pri pozvánke z Nastavení (sendInviteEmail). Pred migráciou 0104 (chýbajú stĺpce) ide pozvánka po
 * starom — bez osobného odkazu (registrácia + kód FP / odkaz Business).
 */
export async function inviteLeadAction(id: string): Promise<LeadActionResult> {
  const t = await getTranslations("publicPage.leads.errors");
  const guard = await requireTrainer();
  if ("error" in guard) return { error: guard.error };
  if (!UUID.test(id)) return { error: t("notFound") };
  if (!mailConfigured()) return { error: t("mailNotConfigured") };
  if (!allowWithinWindow(`lead-invite:${guard.userId}`, 6, 60_000)) return { error: t("tooFast") };

  const supabase = await createClient();
  const {
    res: { data: lead, error: readErr },
    level,
  } = await withColumnFallback(["name, email, status, client_id, invite_token_hash, invite_expires_at", "name, email, status"], (cols) =>
    supabase.from("trainer_leads").select(cols).eq("id", id).eq("trainer_id", guard.userId).maybeSingle(),
  );
  if (readErr) return { error: await dbErr(readErr, "actions") };
  if (!lead) return { error: t("notFound") };
  const row = lead as unknown as { name: string; email: string; status: LeadStatus; invite_token_hash?: string | null; invite_expires_at?: string | null };
  if (!canInviteLead(row.status)) return { error: t("inviteIsClient") };

  const admin = tryCreateAdminClient();
  if (!admin) return { error: t("unavailable") };
  const billing = await getMyTrainerBilling(guard.userId);
  // oslovenie krstným menom; ak sa meno nedá použiť v hlavičke/pozdrave, pozvánka ide bez mena
  const first = cleanRecipientName(String(row.name).split(/\s+/)[0] ?? "");

  // osobný odkaz (po migrácii 0104): token uložíme PRED odoslaním (je v odkaze); pri neúspechu odoslania vrátime pôvodný stav
  let leadPath: string | undefined;
  let restore: { invite_token_hash: string | null; invite_expires_at: string | null } | null = null;
  if (level === 0) {
    const token = newLeadToken();
    restore = { invite_token_hash: row.invite_token_hash ?? null, invite_expires_at: row.invite_expires_at ?? null };
    const { error: tokErr } = await admin
      .from("trainer_leads")
      .update({ invite_token_hash: hashLeadToken(token), invite_expires_at: leadInviteExpiry().toISOString() })
      .eq("id", id)
      .eq("trainer_id", guard.userId);
    if (tokErr && !isMissingColumnError(tokErr)) {
      console.error("inviteLeadAction token:", tokErr.message);
      return { error: t("unavailable") };
    }
    if (!tokErr) leadPath = leadInvitePath(token);
    else restore = null;
  }

  const result = await sendInviteEmail(
    admin,
    { id: guard.userId, email: guard.email, fullName: guard.fullName, business: billing.state.features.branding === true },
    row.email,
    first,
    leadPath ? { leadPath } : {},
  );
  if (!result.ok) {
    if (restore) await admin.from("trainer_leads").update(restore).eq("id", id).eq("trainer_id", guard.userId);
    return { error: t(INVITE_ERROR_KEY[result.code] as never) };
  }

  const next = statusAfterInvite(row.status);
  const { error } = await supabase
    .from("trainer_leads")
    .update({ status: next, status_changed_at: new Date().toISOString(), invited_at: new Date().toISOString() })
    .eq("id", id)
    .eq("trainer_id", guard.userId);
  if (error) return { error: await dbErr(error, "actions") };
  refresh(id);
  return { error: null };
}

/**
 * „Pridať ako klienta“: vytvorí trénerom klienta BEZ účtu rovnakou cestou ako AddClientForm (RLS, limit tarify cez
 * trainerAddClientBlock + DB trigger, CHECK z 0103): meno z leadu, cieľ podľa lead.goal (preložený názov), e-mail a telefón
 * do súkromnej poznámky trénera (trainer_private_notes — clients.notes číta aj klient). Uloží lead.client_id; keď sa
 * záujemca zaregistruje cez osobnú pozvánku, claim_lead_invite ho pripojí k TOMUTO riadku (žiadna duplicita).
 */
export async function addLeadAsClientAction(id: string): Promise<LeadActionResult> {
  const t = await getTranslations("publicPage.leads.errors");
  const guard = await requireTrainer();
  if ("error" in guard) return { error: guard.error };
  if (!UUID.test(id)) return { error: t("notFound") };
  const blocked = await trainerAddClientBlock();
  if (blocked) return { error: blocked };

  const supabase = await createClient();
  const { data: lead, error: readErr } = await supabase.from("trainer_leads").select("name, email, phone, goal, status, client_id").eq("id", id).eq("trainer_id", guard.userId).maybeSingle();
  if (readErr) return { error: await dbErr(readErr, "actions") };
  if (!lead) return { error: t("notFound") };
  if (!canAddLeadAsClient(lead.status as LeadStatus, lead.client_id as string | null)) return { error: t("alreadyClient") };

  const [tg, tn] = await Promise.all([getTranslations("publicPage.lead.goals"), getTranslations("publicPage.leads")]);
  const goalLabel = (tg as unknown as (k: string) => string)(String(lead.goal));
  const goal = goalLabel ? goalLabel.charAt(0).toUpperCase() + goalLabel.slice(1) : null;

  const { data: created, error } = await supabase
    .from("clients")
    .insert({ trainer_id: guard.userId, full_name: String(lead.name).slice(0, 120), goal })
    .select("id")
    .single();
  if (error || !created) {
    console.error("addLeadAsClientAction:", error?.message);
    return { error: t("addClientFailed") };
  }

  const note = tn("clientNote", { email: String(lead.email), phone: lead.phone ? String(lead.phone) : "—" });
  const { error: noteErr } = await supabase.from("trainer_private_notes").insert({ client_id: created.id, scope: "client", trainer_id: guard.userId, notes: note.slice(0, 4000) });
  if (noteErr) console.error("addLeadAsClientAction (poznámka):", noteErr.message);

  // väzba záujemca → klient (stĺpec client_id nemá grant pre trénera, píše sa cez service role po overení vlastníka vyššie)
  const admin = tryCreateAdminClient();
  const { error: linkErr } = admin
    ? await admin.from("trainer_leads").update({ client_id: created.id }).eq("id", id).eq("trainer_id", guard.userId)
    : { error: { message: "no admin" } };
  if (linkErr) {
    console.error("addLeadAsClientAction link:", linkErr.message);
    // bez väzby by vznikol osirelý klient — vrátiť späť
    await supabase.from("clients").delete().eq("id", created.id).eq("trainer_id", guard.userId);
    return { error: t("addClientFailed") };
  }
  refresh(id);
  revalidatePath("/dashboard");
  return { error: null, clientId: created.id as string };
}

/** Zmazanie záujemcu (GDPR) — smie aj read-only účet. Po zmazaní späť na zoznam. */
export async function deleteLeadAction(id: string): Promise<LeadActionResult> {
  const t = await getTranslations("publicPage.leads.errors");
  const guard = await requireTrainer(true);
  if ("error" in guard) return { error: guard.error };
  if (!UUID.test(id)) return { error: t("notFound") };
  const supabase = await createClient();
  const { error } = await supabase.from("trainer_leads").delete().eq("id", id).eq("trainer_id", guard.userId);
  if (error) return { error: await dbErr(error, "actions") };
  refresh();
  redirect("/dashboard/zaujemcovia");
}
