import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSmtpConfig, mailSiteUrl } from "@/lib/mail/config";
import { buildFrom, buildMessage, buildReplyTo } from "@/lib/mail/message";
import { renderLeadMail } from "@/lib/mail/templates";
import { sendMail } from "@/lib/mail/transport";
import { isLocale, type Locale } from "@/lib/i18n/locales";
import { leadMailLink, type LeadInput } from "./leads";

/**
 * E-mail trénerovi o novom záujemcovi (adresa z jeho účtu). Bez nastaveného SMTP je to zalogovaný no-op
 * (sendMail), nikdy nevyhodí výnimku — záujemca je v tom čase už uložený, e-mail je len bonus k zvončeku.
 * Počet e-mailov ohraničuje mäkký limit formulára (reserve_lead_submit: nad 10/hod alebo 40/deň na trénera sa e-mail už
 * neposiela — záujemca sa uloží a zvonček ho ukáže; volajúci to rozhoduje cez `ok_quiet`).
 * `opts.leadId` = odkaz vedie rovno na detail záujemcu (inak na zoznam); `opts.followup` = doplnenie správy.
 * Odpoveď (Reply-To) ide priamo záujemcovi. `service` = služba vybraná vo formulári (už overená, inak prázdna).
 */
export async function sendLeadNotification(
  admin: SupabaseClient,
  trainerId: string,
  lead: LeadInput & { service?: string },
  opts: { leadId?: string | null; followup?: boolean } = {},
): Promise<void> {
  try {
    const cfg = getSmtpConfig();
    if (!cfg) return;
    const [{ data: userRes }, { data: profile }] = await Promise.all([
      admin.auth.admin.getUserById(trainerId),
      admin.from("profiles").select("full_name, locale").eq("id", trainerId).maybeSingle(),
    ]);
    const to = userRes?.user?.email;
    if (!to) return;
    const localeRaw = (profile as { locale?: string } | null)?.locale;
    const locale: Locale = isLocale(localeRaw) ? localeRaw : "sk";
    const site = mailSiteUrl();
    const rendered = renderLeadMail(
      { locale, trainerName: ((profile as { full_name?: string | null } | null)?.full_name ?? "").trim(), lead, link: leadMailLink(site, opts.leadId), followup: opts.followup === true },
      site,
    );
    const message = buildMessage({
      from: buildFrom(null, cfg.fromAddress),
      replyTo: buildReplyTo(lead.email, lead.name),
      to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
    await sendMail(message);
  } catch (err) {
    console.error("publicPage.sendLeadNotification:", err instanceof Error ? err.message : "unknown");
  }
}
