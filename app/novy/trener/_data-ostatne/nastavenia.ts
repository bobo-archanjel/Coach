import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getTrainerAiUsageSummary } from "@/lib/ai/usageSummary";
import { tryCreateAdminClient } from "@/lib/supabase/admin";
import { mailConfigured, mailSiteUrl } from "@/lib/mail/config";
import { loadInviteQuota } from "@/lib/mail/invite";
import { getMyTrainerBilling } from "@/lib/billing/server";
import { brandingPublicUrl } from "@/lib/branding/server";
import { withColumnFallback } from "@/lib/columnFallback";
import { PROFILE_COLUMN_SETS, SERVICE_COLUMN_SETS } from "@/lib/publicPage/server";
import { siteUrl } from "@/lib/site";
import { trainerSubdomainBase } from "@/lib/publicPage/subdomain";
import { readSocials, type Socials } from "@/lib/publicPage/socials";
import { hasFullPageLook } from "@/lib/publicPage/visibility";

/* Dáta pre Nastavenia — dopyty sú skopírované z app/dashboard/nastavenia/page.tsx. */

export interface PageInitial {
  handle: string;
  published: boolean;
  headline: string;
  bio: string;
  location: string;
  online: boolean;
  specializations: string[];
  socials: Socials;
  services: { name: string; description: string; priceText: string; featured: boolean }[];
  testimonials: { author: string; body: string }[];
  galleryCount: number;
  saved: boolean;
  /** stránku, služby alebo referencie sa nepodarilo načítať — uloženie by ich prepísalo prázdnymi */
  loadFailed: boolean;
}

export interface BrandingInitial {
  brandName: string;
  welcomeText: string;
  accent: string | null;
  logoUrl: string | null;
  invitePath: string | null;
}

export interface SettingsData {
  fullName: string;
  email: string;
  deletionRequestedAt: string | null;
  comms: { welcomeBody: string; welcomeEnabled: boolean; mailConfigured: boolean; invitesLeft: number | null; business: boolean };
  brandingUnlocked: boolean;
  branding: BrandingInitial | null;
  pageUnlocked: boolean;
  fullLook: boolean;
  page: PageInitial | null;
  publicBase: { siteHost: string; siteOrigin: string; subdomainBase: string | null };
  aiUsage: { todayCount: number; todayCostUsd: number; weekCount: number; weekCostUsd: number } | null;
  leadsCount: number;
}

export async function loadSettings(supabase: SupabaseClient, user: User): Promise<SettingsData> {
  const billing = await getMyTrainerBilling(user.id);
  const brandingUnlocked = billing.state.features.branding === true;
  const pageUnlocked = !billing.state.readOnly;
  const fullLook = pageUnlocked && hasFullPageLook(billing.state.accessTier);

  const brandingBlock = async () => {
    let brandingRow: Record<string, string | null> | null = null;
    let page: PageInitial | null = null;
    if (!pageUnlocked) return { brandingRow, page };
    const base = "brand_name, accent_color, welcome_text, logo_path, photo_path, invite_slug";
    const [res, [prof, svc, gal, tst]] = await Promise.all([
      withColumnFallback([`${base}, logo_dark_path, icon_apple_path, invite_photo_path`, `${base}, logo_dark_path, icon_apple_path`, base] as const, (cols) => supabase.from("trainer_branding").select(cols).eq("trainer_id", user.id).maybeSingle()),
      Promise.all([
        withColumnFallback(PROFILE_COLUMN_SETS, (cols) => supabase.from("trainer_public_profiles").select(cols).eq("trainer_id", user.id).maybeSingle()).then(({ res }) => res),
        withColumnFallback(SERVICE_COLUMN_SETS, (cols) => supabase.from("trainer_services").select(cols).eq("trainer_id", user.id).order("position")).then(({ res }) => res),
        supabase.from("trainer_gallery").select("id, path").eq("trainer_id", user.id).order("position"),
        supabase.from("trainer_testimonials").select("author, body").eq("trainer_id", user.id).order("position"),
      ]),
    ]);
    brandingRow = (res.res.data as unknown as Record<string, string | null> | null) ?? null;
    const pr = (prof.error ? null : prof.data) as { handle: string; published: boolean; headline: string; bio: string; location: string; online: boolean; specializations: string[]; socials: unknown } | null;
    const svcRows = (svc.error ? [] : (svc.data ?? [])) as unknown as { name: string; description: string; price_text: string; featured?: boolean }[];
    page = {
      handle: pr?.handle ?? "",
      published: pr?.published ?? false,
      headline: pr?.headline ?? "",
      bio: pr?.bio ?? "",
      location: pr?.location ?? "",
      online: pr?.online ?? false,
      specializations: pr?.specializations ?? [],
      socials: readSocials(pr?.socials),
      services: svcRows.map((s) => ({ name: s.name, description: s.description, priceText: s.price_text, featured: s.featured === true })),
      testimonials: ((tst.error ? [] : tst.data) ?? []).map((r) => ({ author: r.author as string, body: r.body as string })),
      galleryCount: (gal.error ? [] : (gal.data ?? [])).length,
      saved: !!pr,
      loadFailed: !!prof.error || !!svc.error || !!tst.error,
    };
    return { brandingRow, page };
  };

  const smtpReady = mailConfigured();
  const commsBlock = async () => {
    let welcomeRow: { body: string; enabled: boolean } | null = null;
    let invitesLeft: number | null = null;
    const adminForQuota = smtpReady ? tryCreateAdminClient() : null;
    const [{ data: w, error: wErr }, quota] = await Promise.all([
      supabase.from("trainer_welcome_messages").select("body, enabled").eq("trainer_id", user.id).maybeSingle(),
      adminForQuota ? loadInviteQuota(adminForQuota, user.id) : Promise.resolve(null),
    ]);
    if (!wErr) welcomeRow = (w as { body: string; enabled: boolean } | null) ?? null;
    if (quota) invitesLeft = quota.now;
    return { welcomeRow, invitesLeft };
  };

  const [{ brandingRow, page }, { welcomeRow, invitesLeft }, aiUsage, deletionRequestedAt, leads] = await Promise.all([
    brandingBlock(),
    commsBlock(),
    getTrainerAiUsageSummary(supabase, user.id),
    supabase
      .from("profiles")
      .select("deletion_requested_at")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data, error }) => (error ? null : ((data?.deletion_requested_at as string | null) ?? null))),
    supabase.from("trainer_leads").select("id", { count: "exact", head: true }).eq("trainer_id", user.id),
  ]);

  let siteHost = "myfitpilot.sk";
  try {
    siteHost = new URL(mailSiteUrl()).host;
  } catch {
    /* predvolený host */
  }

  return {
    fullName: (user.user_metadata?.full_name as string | undefined) ?? "—",
    email: user.email ?? "—",
    deletionRequestedAt,
    comms: { welcomeBody: welcomeRow?.body ?? "", welcomeEnabled: welcomeRow?.enabled ?? true, mailConfigured: smtpReady, invitesLeft, business: brandingUnlocked },
    brandingUnlocked,
    branding: brandingRow
      ? {
          brandName: brandingRow.brand_name ?? "",
          welcomeText: brandingRow.welcome_text ?? "",
          accent: brandingRow.accent_color ?? null,
          logoUrl: brandingPublicUrl(brandingRow.logo_path),
          invitePath: brandingRow.invite_slug ? `/pozvanka/${brandingRow.invite_slug}` : null,
        }
      : { brandName: "", welcomeText: "", accent: null, logoUrl: null, invitePath: null },
    pageUnlocked,
    fullLook,
    page,
    publicBase: { siteHost, siteOrigin: siteUrl(), subdomainBase: trainerSubdomainBase() },
    aiUsage: aiUsage ?? null,
    leadsCount: leads.count ?? 0,
  };
}

