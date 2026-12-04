"use server";

// FitPilot /novy — server actions paralelného prihlásenia a onboardingu (feature/design_slop).
// Overenie kódu a prihlásenie heslom sa NErobí tu: používa sa pôvodný `verifySignupCodeAction`
// a `loginAction` z app/prihlasenie/actions.ts (lockout, CAPTCHA, generické chyby). Tu je len to,
// čo pôvodná appka nemá: poslanie kódu bez hesla (signInWithOtp), rozhodnutie o ďalšom kroku
// po prihlásení a zápisy onboardingu — výhradne do tabuliek a stĺpcov, ktoré už existujú
// a RLS ich povoľuje prihlásenému používateľovi (žiadne migrácie).

import { createHash, randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { createClient, getMyClient, getProfile } from "@/lib/supabase/server";
import { tryCreateAdminClient } from "@/lib/supabase/admin";
import { getUserLocale } from "@/lib/i18n/server";
import { TERMS_VERSION } from "@/lib/legal/terms";
import { trainerBlock } from "@/lib/billing/server";
import { allowWithinWindow } from "@/lib/rateLimitMemory";
import { validateHandle } from "@/lib/publicPage/handle";
import { LIMITS, parseTags } from "@/lib/publicPage/profile";

const MAX_INPUT_LENGTH = 320;
/** Rovnaké stropy ako resend kódu v pôvodnej appke (lockout počítadlá v 15-min okne). */
const MAX_SEND_PER_EMAIL = 5;
const MAX_SEND_PER_IP = 15;
/** claim_client_role (0068) pustí zmenu roly len do 10 minút od vytvorenia účtu — rezerva 1 min. */
const CLIENT_ROLE_WINDOW_MS = 9 * 60_000;

function shortHash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 24);
}

async function clientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || h.get("x-real-ip")?.trim() || "unknown";
}

/** Token z Turnstile — GoTrue ho overuje sám (rovnako ako v pôvodnej appke), tu sa len prepošle. */
function captchaOptions(raw: unknown): { captchaToken?: string } {
  const token = typeof raw === "string" ? raw.trim() : "";
  return token && token.length <= 4096 ? { captchaToken: token } : {};
}

export interface SendOtpState {
  error: string | null;
  /** o koľko sekúnd sa dá poslať ďalší kód */
  cooldown: number;
}

/**
 * Pošle 6-miestny kód na e-mail BEZ hesla (`signInWithOtp`, `shouldCreateUser`). Nový e-mail
 * vytvorí účet, existujúci prihlási. Vyžaduje v Supabase šablónu „Magic Link“ s {{ .Token }}
 * (docs/email-templates/prihlasenie-kodom.html). Odpoveď neprezrádza, či účet existuje.
 * Kód potom overí pôvodný `verifySignupCodeAction` (verifyOtp type "email").
 */
export async function sendOtpAction(rawEmail: string, rawCaptchaToken: string, honeypot: string): Promise<SendOtpState> {
  const [tv, te, ta] = await Promise.all([
    getTranslations("auth.verify"),
    getTranslations("auth.errors"),
    getTranslations("auth"),
  ]);
  // honeypot: rovnaká chyba ako pri bežnom zlyhaní, bot sa nedozvie, že bol odhalený
  if (typeof honeypot === "string" && honeypot.trim() !== "") return { error: tv("resendFailed"), cooldown: 0 };

  const email = (typeof rawEmail === "string" ? rawEmail : "").trim().toLowerCase();
  if (!email || email.length > MAX_INPUT_LENGTH || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: ta("emailInvalid"), cooldown: 0 };
  }

  const ids = { email: `otp-send:${shortHash(email)}`, ip: `otp-send-ip:${shortHash(await clientIp())}` };
  const admin = tryCreateAdminClient();
  if (admin) {
    const [byEmail, byIp] = await Promise.all([
      admin.rpc("check_login_lockout", { p_identifier: ids.email, p_max: MAX_SEND_PER_EMAIL }),
      admin.rpc("check_login_lockout", { p_identifier: ids.ip, p_max: MAX_SEND_PER_IP }),
    ]);
    if (byEmail.data === true || byIp.data === true) return { error: tv("resendLimit"), cooldown: 0 };
    await Promise.all([ids.email, ids.ip].map((id) => admin.rpc("record_failed_login", { p_identifier: id })));
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    // data: jazyk účtu (profil + jazyk e-mailu); platí len pri založení nového účtu
    options: { shouldCreateUser: true, data: { locale: await getUserLocale() }, ...captchaOptions(rawCaptchaToken) },
  });
  if (error) {
    if (error.code === "captcha_failed" || /captcha/i.test(error.message)) return { error: te("captcha"), cooldown: 0 };
    const wait = error.message.match(/after (\d+) seconds?/);
    if (error.status === 429 && wait) return { error: null, cooldown: Number(wait[1]) };
    if (error.status === 429 || /rate limit/i.test(error.message)) return { error: tv("resendLimit"), cooldown: 0 };
    if ((typeof error.status === "number" && error.status >= 500) || /error sending|smtp|failed to send/i.test(error.message)) {
      console.error("novy.sendOtpAction: e-mail sa nepodarilo odoslať:", error.status, error.message);
      return { error: tv("sendFailed"), cooldown: 0 };
    }
    console.error("novy.sendOtpAction:", error.status, error.message);
    return { error: tv("resendFailed"), cooldown: 0 };
  }
  return { error: null, cooldown: 60 };
}

export interface NextStepState {
  /** "role" = čerstvý účet bez súhlasu (výber roly + súhlas), "go" = rovno do appky */
  step: "role" | "go";
  redirectTo: string;
  /** či sa ešte dá zvoliť klient (claim_client_role: účet najviac 10 minút starý) */
  clientAllowed: boolean;
  /** meno z profilu (predvyplnenie, napr. z Google) */
  fullName: string;
}

/** Po úspešnom overení kódu: čerstvý účet (nikdy neodsúhlasil podmienky) → výber roly, inak do appky. */
export async function nextStepAction(): Promise<NextStepState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const fallback: NextStepState = { step: "go", redirectTo: "/dashboard", clientAllowed: false, fullName: "" };
  if (!user) return fallback;
  const { data: profile } = await getProfile(user.id);
  const redirectTo = profile?.role === "client" ? "/portal" : "/dashboard";
  const fullName = profile?.full_name ?? "";
  // terms_version === null = podmienky ešte nikdy neodsúhlasil (nový účet); undefined = nevieme
  const isNew = profile?.role === "trainer" && profile.terms_version === null;
  if (!isNew) return { step: "go", redirectTo, clientAllowed: false, fullName };
  const age = Date.now() - new Date(user.created_at).getTime();
  return { step: "role", redirectTo, clientAllowed: Number.isFinite(age) && age < CLIENT_ROLE_WINDOW_MS, fullName };
}

export interface RoleState {
  ok: boolean;
  error: "consent" | "stale" | "generic" | null;
}

/**
 * „Pokračovať“ na výbere roly: zapíše súhlas s podmienkami (RPC accept_terms, rovnako ako
 * acceptTermsAction — ten ale presmeruje do appky, čo tu nechceme) a pri klientovi zavolá
 * claim_client_role (rovnako ako /auth/callback). Rolu trénera má čerstvý účet už z DB triggera.
 */
export async function completeRoleAction(role: "client" | "trainer", consent: boolean): Promise<RoleState> {
  if (consent !== true) return { ok: false, error: "consent" };
  if (role !== "client" && role !== "trainer") return { ok: false, error: "generic" };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "generic" };

  if (role === "client") {
    const { error } = await supabase.rpc("claim_client_role");
    if (error) {
      console.error("novy.claim_client_role:", error.message);
      return { ok: false, error: /not_fresh_account/.test(error.message) ? "stale" : "generic" };
    }
  } else {
    const { data: profile } = await getProfile(user.id);
    if (profile?.role !== "trainer") return { ok: false, error: "generic" };
  }
  const { error: termsError } = await supabase.rpc("accept_terms", { p_version: TERMS_VERSION });
  if (termsError) {
    console.error("novy.accept_terms:", termsError.message);
    return { ok: false, error: "generic" };
  }
  return { ok: true, error: null };
}

export interface NameState {
  error: "required" | "tooLong" | "generic" | null;
}

/** Meno do profilu (profiles.full_name — update vlastného riadku povoľuje RLS aj grant z 0036). */
export async function saveNameAction(rawName: string): Promise<NameState> {
  const name = (typeof rawName === "string" ? rawName : "").replace(/\s+/g, " ").trim();
  if (!name) return { error: "required" };
  if (name.length > 120) return { error: "tooLong" };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "generic" };
  if (!allowWithinWindow(`novy-name:${user.id}`, 20, 10 * 60_000)) return { error: "generic" };
  const { error } = await supabase.from("profiles").update({ full_name: name }).eq("id", user.id);
  if (error) {
    console.error("novy.saveName:", error.message);
    return { error: "generic" };
  }
  return { error: null };
}

/** Kód klienta (FP-…) tak ako ho ukazuje profil v portáli: vlastný clients riadok + poistka ensure_self_client. */
export async function loadClientCodeAction(): Promise<{ code: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { code: null };
  const { data: existing } = await getMyClient(user.id);
  if (existing?.invite_code) return { code: existing.invite_code };
  // poistka (starší účet / účet vytvorený mimo appky) — idempotentné, ako v profile portálu
  await supabase.rpc("ensure_self_client");
  const { data: created } = await supabase
    .from("clients")
    .select("invite_code")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return { code: created?.invite_code ?? null };
}

export interface SpecState {
  error: "max" | "tooLong" | "generic" | null;
}

function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 20)
    .replace(/-+$/g, "");
}

/**
 * Špecializácie trénera → trainer_public_profiles.specializations (RLS 0083: tréner píše len svoj
 * riadok). Existujúca stránka sa len doplní; ak ešte nie je, vznikne NEZVEREJNENÁ (published=false)
 * s adresou z mena + náhodnou príponou (neskôr ju zmení v Nastaveniach).
 */
export async function saveSpecializationsAction(raw: string[]): Promise<SpecState> {
  const specializations = parseTags(Array.isArray(raw) ? raw.slice(0, 50) : []);
  if (specializations.length === 0) return { error: null };
  if (specializations.length > LIMITS.specializations) return { error: "max" };
  if (specializations.some((s) => Array.from(s).length > LIMITS.specializationLen)) return { error: "tooLong" };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "generic" };
  const { data: profile } = await getProfile(user.id);
  if (profile?.role !== "trainer") return { error: "generic" };
  if (await trainerBlock()) return { error: "generic" };
  if (!allowWithinWindow(`novy-spec:${user.id}`, 20, 10 * 60_000)) return { error: "generic" };

  const now = new Date().toISOString();
  const { data: existing, error: readError } = await supabase
    .from("trainer_public_profiles")
    .select("handle")
    .eq("trainer_id", user.id)
    .maybeSingle();
  if (readError) {
    console.error("novy.saveSpecializations (read):", readError.message);
    return { error: "generic" };
  }
  if (existing) {
    const { error } = await supabase
      .from("trainer_public_profiles")
      .update({ specializations, updated_at: now })
      .eq("trainer_id", user.id);
    if (error) {
      console.error("novy.saveSpecializations (update):", error.message);
      return { error: "generic" };
    }
    return { error: null };
  }

  const base = slugify(profile.full_name ?? "") || "trener";
  for (let attempt = 0; attempt < 4; attempt++) {
    const candidate = validateHandle(`${base}-${randomBytes(3).toString("hex")}`);
    if (!candidate.ok) continue;
    const { error } = await supabase.from("trainer_public_profiles").insert({
      trainer_id: user.id,
      handle: candidate.value,
      published: false,
      specializations,
      updated_at: now,
    });
    if (!error) return { error: null };
    // obsadená adresa → ďalší pokus s inou príponou; iná chyba končí
    if (error.code !== "23505") {
      console.error("novy.saveSpecializations (insert):", error.message);
      return { error: "generic" };
    }
  }
  return { error: "generic" };
}
