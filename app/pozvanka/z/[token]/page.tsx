import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { V6_THEME_COOKIE, parseV6Theme, v6ThemeColor } from "@/app/v6design/theme";
import tokens from "@/app/v6design/styles/tokens.module.css";
import brand from "@/app/components/branding.module.css";
import { LogoMark } from "@/app/components/LogoMark";
import { getMyClient, getProfile, getUser } from "@/lib/supabase/server";
import { tryCreateAdminClient } from "@/lib/supabase/admin";
import { loadBrandingForTrainer } from "@/lib/branding/server";
import { brandStyle } from "@/lib/branding/theme";
import { allowWithinWindow } from "@/lib/rateLimitMemory";
import { lookupLeadInvite } from "@/lib/publicPage/leadInviteServer";
import styles from "../../invite.module.css";
import { LeadJoin } from "./LeadJoin";

/* Osobná pozvánka záujemcu (0104) — odkaz /pozvanka/z/<token> z e-mailu „Poslať pozvánku“ pri záujemcovi. Funguje pre
   KAŽDÚ tarifu: s Business ukáže značku trénera (logo, farby, uvítací text), inak neutrálny FitPilot vzhľad s menom
   trénera. Odkaz je tajný (256 bitov, v DB len hash), platí 30 dní a po spárovaní sa zneplatní; stránka je NEINDEXOVATEĽNÁ
   a bez referrera. Neplatný, expirovaný aj už použitý odkaz (a prekročený limit pokusov) vyzerajú rovnako — žiadna
   enumerácia. Neprihlásený → registrácia/prihlásenie (cookie fp_lead_invite ho po návrate vráti na túto stránku cez kartu
   v portáli); prihlásený klient → „Pripojiť sa“ (claim_lead_invite). Nič sa nespáruje bez jeho kliknutia. */

export const dynamic = "force-dynamic";

const MAX_LOOKUPS_PER_IP = 30;
const WINDOW_MS = 10 * 60_000;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("branding.leadInvite");
  return { title: t("metaTitle"), robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };
}

export async function generateViewport(): Promise<Viewport> {
  return { themeColor: v6ThemeColor(parseV6Theme((await cookies()).get(V6_THEME_COOKIE)?.value)) };
}

export default async function LeadInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "unknown";
  const [ti, t, tp, tpair, theme] = await Promise.all([
    getTranslations("branding.leadInvite"),
    getTranslations("branding"),
    getTranslations("branding.inviteLanding"),
    getTranslations("branding.invitePairing"),
    cookies().then((c) => parseV6Theme(c.get(V6_THEME_COOKIE)?.value)),
  ]);

  const info = allowWithinWindow(`lead-invite-lookup:${ip}`, MAX_LOOKUPS_PER_IP, WINDOW_MS) ? await lookupLeadInvite(token) : null;

  if (!info) {
    return (
      <div className={tokens.root} data-theme={theme} data-v6-root="">
        <main className={styles.shell}>
          <div className={styles.card} data-testid="lead-invite-invalid">
            <LogoMark className={styles.logo} />
            <h1 className={styles.heading}>{ti("invalidTitle")}</h1>
            <p className={styles.welcome}>{ti("invalidText")}</p>
            <p className={styles.powered}>{t("poweredBy")}</p>
          </div>
        </main>
      </div>
    );
  }

  const admin = tryCreateAdminClient();
  const [branding, trainerRow] = await Promise.all([
    loadBrandingForTrainer(info.trainerId),
    admin ? admin.from("profiles").select("full_name").eq("id", info.trainerId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const trainerName = ((trainerRow.data as { full_name?: string | null } | null)?.full_name ?? "").trim();

  type Viewer = "guest" | "clientFree" | "clientPaired" | "clientHasTrainer" | "trainer";
  let viewer: Viewer = "guest";
  const {
    data: { user },
  } = await getUser();
  if (user) {
    const { data: profile } = await getProfile(user.id);
    if (profile?.role === "trainer") viewer = "trainer";
    else if (profile?.role === "client") {
      const { data: me } = await getMyClient(user.id);
      viewer = !me?.trainer_id ? "clientFree" : me.trainer_id === info.trainerId ? "clientPaired" : "clientHasTrainer";
    }
  }

  const heading = branding?.brandName ? tp("heading", { brand: branding.brandName }) : trainerName ? ti("headingTrainer", { trainer: trainerName }) : tp("headingNoName");

  return (
    <div className={`${tokens.root} ${branding?.theme ? brand.branded : ""}`} style={brandStyle(branding?.theme ?? null)} data-theme={theme} data-v6-root="">
      <main className={styles.shell}>
        <div className={styles.card} data-testid="lead-invite" data-branded={branding ? "1" : "0"}>
          {branding?.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={branding.logoUrl} alt="" className={styles.logo} />
          ) : (
            <LogoMark className={styles.logo} />
          )}
          <h1 className={styles.heading}>{heading}</h1>
          <p className={styles.welcome}>{branding?.welcomeText || ti("welcome")}</p>
          {viewer === "guest" && (
            <>
              <Link href="/prihlasenie#register" className={styles.cta} data-testid="lead-invite-cta">
                {tp("cta")}
              </Link>
              <p className={styles.steps}>{tp("steps")}</p>
              <p className={styles.loginRow}>
                {tp("haveAccount")}{" "}
                <Link href="/prihlasenie" className={styles.login}>
                  {tp("login")}
                </Link>
              </p>
            </>
          )}
          {viewer === "clientFree" && <LeadJoin token={token} labels={{ text: tpair("text"), join: tpair("join"), joining: tpair("joining"), pairedText: ti("pairedText"), toPortal: ti("toPortal") }} />}
          {viewer === "clientPaired" && (
            <>
              <p className={styles.steps} data-testid="lead-invite-paired">
                {ti("pairedText")}
              </p>
              <Link href="/portal" className={styles.cta}>
                {ti("toPortal")}
              </Link>
            </>
          )}
          {viewer === "clientHasTrainer" && (
            <>
              <p className={styles.steps} data-testid="lead-invite-has-trainer">
                {ti("hasTrainerText")}
              </p>
              <Link href="/portal/profil" className={styles.cta}>
                {tp("hasTrainerLink")}
              </Link>
            </>
          )}
          {viewer === "trainer" && (
            <>
              <p className={styles.steps} data-testid="lead-invite-is-trainer">
                {tp("isTrainer")}
              </p>
              <Link href="/dashboard" className={styles.cta}>
                {tp("isTrainerLink")}
              </Link>
            </>
          )}
          <p className={styles.powered}>{t("poweredBy")}</p>
        </div>
      </main>
    </div>
  );
}
