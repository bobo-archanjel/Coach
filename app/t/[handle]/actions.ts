"use server";

// Formulár „Chcem trénovať s tebou“ na verejnej stránke trénera. Server action je verejný endpoint
// BEZ prihlásenia, takže TU sa overuje všetko: honeypot, limit z IP v pamäti, validácia a čistenie
// vstupu, Cloudflare Turnstile (siteverify), viditeľnosť stránky (publikovaná + aktívna tarifa, cez RPC),
// atómové limity v DB (reserve_lead_submit: IP, tréner, duplicita) a až potom zápis cez service role
// (na trainer_leads nie je žiadna INSERT politika pre anon/authenticated). Voliteľne vybraná služba sa
// uloží len ako presný názov jednej zo služieb trénera (resolveLeadService), inak bez služby.
// Tá istá adresa tomu istému trénerovi do 24 h = doplnenie správy k pôvodnému záujemcovi (návštevník vidí rovnakú
// úspešnú hlášku — nič sa neprezradí); nad mäkkým limitom trénera sa záujemca uloží, ale e-mail sa nepošle (0104).

import { headers } from "next/headers";
import { after } from "next/server";
import { getTranslations } from "next-intl/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { tryCreateAdminClient } from "@/lib/supabase/admin";
import { isMissingColumnError, isMissingFunctionError } from "@/lib/columnFallback";
import { allowWithinWindow } from "@/lib/rateLimitMemory";
import { isHoneypotTripped } from "@/lib/turnstile";
import { verifyTurnstile } from "@/lib/turnstileVerify";
import { isHandleShape } from "@/lib/publicPage/handle";
import {
  LEAD_CONSENT_VERSION,
  LEAD_SUBMIT_LIMITS,
  appendFollowup,
  isFollowupDecision,
  isLeadStatus,
  isQuietDecision,
  resolveLeadService,
  statusAfterFollowup,
  validateLead,
  type LeadSubmitDecision,
} from "@/lib/publicPage/leads";
import { clientIp, hashValue } from "@/lib/publicPage/ip";
import { sendLeadNotification } from "@/lib/publicPage/leadMail";

export interface LeadFormState {
  error: string | null;
  sent: boolean;
}

const DECISION_KEY: Record<Exclude<LeadSubmitDecision, "ok" | "ok_quiet" | "followup" | "followup_quiet">, string> = {
  duplicate: "duplicate",
  ip_hour: "tooMany",
  ip_day: "tooMany",
  trainer_hour: "trainerBusy",
  trainer_day: "trainerBusy",
};

/** Vybraná služba z formulára → presný názov jednej zo služieb trénera, inak "" (aj pri chybe čítania — lead sa neodmietne). */
async function pickedService(admin: SupabaseClient, trainerId: string, raw: FormDataEntryValue | null): Promise<string> {
  if (typeof raw !== "string" || raw.trim() === "") return "";
  const { data, error } = await admin.from("trainer_services").select("name").eq("trainer_id", trainerId);
  if (error) {
    console.error("publicPage.submitLead services:", error.message);
    return "";
  }
  return resolveLeadService(raw, ((data ?? []) as { name?: unknown }[]).map((r) => (typeof r.name === "string" ? r.name : "")));
}

export async function submitLeadAction(_prev: LeadFormState, formData: FormData): Promise<LeadFormState> {
  const t = await getTranslations("publicPage.lead.errors");

  // honeypot: bot vyplnil skryté pole → tvárime sa, že sa odoslalo (nič sa neuloží)
  if (isHoneypotTripped(formData)) return { error: null, sent: true };

  const handleRaw = formData.get("handle");
  const handle = typeof handleRaw === "string" ? handleRaw.trim().toLowerCase() : "";
  if (!isHandleShape(handle)) return { error: t("unavailable"), sent: false };

  const ip = clientIp(await headers());
  // rýchla ochrana v pamäti (proti skriptu); autoritatívne limity sú v DB
  if (!allowWithinWindow(`lead-form:${ip}`, 6, 10 * 60_000)) return { error: t("tooMany"), sent: false };

  const parsed = validateLead({
    name: formData.get("name"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    goal: formData.get("goal"),
    experience: formData.get("experience"),
    availability: formData.get("availability"),
    message: formData.get("message"),
    consent: formData.get("consent"),
  });
  if (!parsed.ok) return { error: t(parsed.code), sent: false };

  // Turnstile až po lacných kontrolách (token je jednorazový a siteverify je sieťové volanie)
  const captcha = await verifyTurnstile(formData.get("turnstile"), ip);
  if (captcha === "failed") return { error: t("captcha"), sent: false };
  if (captcha === "unavailable") return { error: t("unavailable"), sent: false };

  const admin = tryCreateAdminClient();
  if (!admin) return { error: t("unavailable"), sent: false };

  // stránka musí byť teraz viditeľná (publikovaná + aktívna tarifa) — inak rovnaká chyba ako pri výpadku
  const { data: trainerId, error: targetErr } = await admin.rpc("get_public_trainer_target", { p_handle: handle });
  if (targetErr) {
    console.error("publicPage.submitLead target:", targetErr.message);
    return { error: t("unavailable"), sent: false };
  }
  if (typeof trainerId !== "string") return { error: t("unavailable"), sent: false };

  const ipHash = hashValue("ip", ip);
  const emailHash = hashValue("email", parsed.value.email);
  const L = LEAD_SUBMIT_LIMITS;
  const reserve = await admin.rpc("reserve_lead_submit", {
    p_trainer: trainerId,
    p_ip_hash: ipHash,
    p_email_hash: emailHash,
    p_email: parsed.value.email,
    p_ip_hour_limit: L.perIpHour,
    p_ip_day_limit: L.perIpDay,
    p_trainer_hour_quiet: L.perTrainerHourQuiet,
    p_trainer_day_quiet: L.perTrainerDayQuiet,
    p_trainer_hour_hard: L.perTrainerHour,
    p_trainer_day_hard: L.perTrainerDay,
    p_email_cooldown_hours: L.emailCooldownHours,
    p_max_followups: L.maxFollowups,
  });
  let reserved = reserve.data as unknown;
  let resErr = reserve.error;
  if (resErr && isMissingFunctionError(resErr)) {
    // pred migráciou 0104: staré správanie (jeden limit na trénera = mäkké hodnoty, duplicita = chyba, bez doplnenia)
    ({ data: reserved, error: resErr } = await admin.rpc("reserve_lead_submit", {
      p_trainer: trainerId,
      p_ip_hash: ipHash,
      p_email_hash: emailHash,
      p_ip_hour_limit: L.perIpHour,
      p_ip_day_limit: L.perIpDay,
      p_trainer_hour_limit: L.perTrainerHourQuiet,
      p_trainer_day_limit: L.perTrainerDayQuiet,
      p_email_cooldown_hours: L.emailCooldownHours,
    }));
  }
  if (resErr) {
    console.error("publicPage.submitLead reserve:", resErr.message);
    return { error: t("unavailable"), sent: false };
  }
  const row = (Array.isArray(reserved) ? reserved[0] : reserved) as { status: LeadSubmitDecision; attempt_id: string | null; lead_id?: string | null } | null;
  if (!row) return { error: t("unavailable"), sent: false };
  const decision = row.status;
  const accepted = decision === "ok" || decision === "ok_quiet" || decision === "followup" || decision === "followup_quiet";
  if (!accepted || !row.attempt_id) {
    const key = DECISION_KEY[decision as keyof typeof DECISION_KEY];
    return { error: t((key ?? "unavailable") as "unavailable"), sent: false };
  }
  const attemptId = row.attempt_id;
  const v = parsed.value;
  const failed = async (msg: string): Promise<LeadFormState> => {
    console.error("publicPage.submitLead:", msg);
    // rezervácia limitu sa vráti, nech chyba servera nepripraví návštevníka o pokus
    await admin.from("trainer_lead_attempts").delete().eq("id", attemptId);
    return { error: t("unavailable"), sent: false };
  };

  // ---- doplnenie správy k existujúcemu záujemcovi
  if (isFollowupDecision(decision)) {
    const leadId = row.lead_id;
    if (!leadId) return failed("followup without lead_id");
    const tl = await getTranslations("publicPage.lead");
    let updated = false;
    for (let attempt = 0; attempt < 2 && !updated; attempt++) {
      const { data: cur, error: curErr } = await admin.from("trainer_leads").select("message, status, service_name").eq("id", leadId).eq("trainer_id", trainerId).maybeSingle();
      if (curErr && isMissingColumnError(curErr)) break;
      if (curErr || !cur) return failed(`followup read: ${curErr?.message ?? "missing"}`);
      const joined = appendFollowup(String(cur.message ?? ""), v.message, new Date(), tl("followupLabel"));
      if (joined === cur.message) {
        updated = true; // prázdne doplnenie — nič sa nemení (pokus sa započítal)
        break;
      }
      const status = isLeadStatus(cur.status) ? cur.status : "new";
      const next = statusAfterFollowup(status);
      const patch: Record<string, unknown> = { message: joined };
      if (next !== status) Object.assign(patch, { status: next, status_changed_at: new Date().toISOString() });
      // optimistická kontrola: medzitým sa správa nezmenila (súbežné doplnenie)
      const { data: done, error: upErr } = await admin.from("trainer_leads").update(patch).eq("id", leadId).eq("message", cur.message).select("id");
      if (upErr) return failed(`followup update: ${upErr.message}`);
      updated = (done?.length ?? 0) > 0;
      if (updated && !isQuietDecision(decision) && v.message) {
        after(() => sendLeadNotification(admin, trainerId, { ...v, service: String(cur.service_name ?? "") }, { leadId, followup: true }));
      }
    }
    if (!updated) return failed("followup conflict");
    return { error: null, sent: true };
  }

  // ---- nový záujemca
  const service = await pickedService(admin, trainerId, formData.get("service"));
  const lead = {
    trainer_id: trainerId,
    name: v.name,
    email: v.email,
    phone: v.phone,
    goal: v.goal,
    experience: v.experience,
    availability: v.availability,
    message: v.message,
    consent_version: LEAD_CONSENT_VERSION,
    consent_at: new Date().toISOString(),
    ip_hash: ipHash,
  };
  const withService: Record<string, unknown> = service ? { ...lead, service_name: service } : lead;
  const insert = (rec: Record<string, unknown>) => admin.from("trainer_leads").insert(rec).select("id").single();
  let { data: created, error: insErr } = await insert(withService);
  // pred migráciou 0091 stĺpec service_name chýba → záujemca sa uloží bez služby (nesmie sa stratiť)
  if (insErr && service && isMissingColumnError(insErr)) ({ data: created, error: insErr } = await insert(lead));
  if (insErr || !created) return failed(`insert: ${insErr?.message ?? "no row"}`);

  // e-mail trénerovi až po odoslaní odpovede (zvonček v appke berie počet z DB, e-mail je bonus); nad mäkkým limitom bez e-mailu
  if (!isQuietDecision(decision)) {
    const leadId = (created as { id?: string }).id ?? null;
    after(() => sendLeadNotification(admin, trainerId, { ...v, service }, { leadId }));
  }
  return { error: null, sent: true };
}
