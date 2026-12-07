import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { V6_THEME_COOKIE, parseV6Theme, v6ThemeColor } from "@/app/v6design/theme";
import tokens from "@/app/v6design/styles/tokens.module.css";
import brand from "@/app/components/branding.module.css";
import { LogoMark } from "@/app/components/LogoMark";
import { getMyClient, getProfile, getUser } from "@/lib/supabase/server";
import { loadBrandingByInviteSlug } from "@/lib/branding/server";
import { brandStyle } from "@/lib/branding/theme";
import { allowWithinWindow } from "@/lib/rateLimitMemory";
import styles from "../invite.module.css";

/* Pozývacia stránka trénera s Business: ukáže LEN jeho verejnú značku (názov, logo, vlastná fotka pozvánky,
   uvítací text, farba). Odkaz je tajný (80 bitov) a stránka je zámerne NEINDEXOVATEĽNÁ
   a bez referrera. Neplatný odkaz, tréner bez Business aj prekročený limit pokusov končia
   rovnako — generickým 404 (nedá sa rozlíšiť, čo z toho nastalo → žiadna enumerácia).
   Návšteva platného odkazu si zapamätá pozvánku (cookie `fp_invite`, middleware.ts); po
   registrácii/prihlásení portál ponúkne kartu „Pripojiť sa“ a klient sa jedným klikom spáruje
   s trénerom (claim_invite, 0077). Nič sa nespáruje bez jeho súhlasu. */

export const dynamic = "force-dynamic";

const MAX_LOOKUPS_PER_IP = 30;
const WINDOW_MS = 10 * 60_000;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("branding.inviteLanding");
  return {
    title: t("metaTitle"),
    robots: { index: false, follow: false, nocache: true },
    referrer: "no-referrer",
  };
}

export async function generateViewport(): Promise<Viewport> {
  return { themeColor: v6ThemeColor(parseV6Theme((await cookies()).get(V6_THEME_COOKIE)?.value)) };
}

export default async function InvitePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "unknown";
  // prekročený limit = rovnaká odpoveď ako neplatný odkaz (nič sa nedá rozlíšiť)
  if (!allowWithinWindow(`invite-lookup:${ip}`, MAX_LOOKUPS_PER_IP, WINDOW_MS)) notFound();

  const branding = await loadBrandingByInviteSlug(slug);
  if (!branding) notFound();

  const [t, ti, theme] = await Promise.all([
    getTranslations("branding"),
    getTranslations("branding.inviteLanding"),
    cookies().then((c) => parseV6Theme(c.get(V6_THEME_COOKIE)?.value)),
  ]);

  // Prihlásený človek nemá dostať „Vytvoriť účet“ (viedlo by na registráciu) — CTA podľa stavu.
  type Viewer = "guest" | "clientFree" | "clientHasTrainer" | "trainer";
  let viewer: Viewer = "guest";
  const {
    data: { user },
  } = await getUser();
  if (user) {
    const { data: profile } = await getProfile(user.id);
    if (profile?.role === "trainer") viewer = "trainer";
    else if (profile?.role === "client") {
      const { data: me } = await getMyClient(user.id);
      viewer = me?.trainer_id ? "clientHasTrainer" : "clientFree";
    }
  }

  return (
    <div
      className={`${tokens.root} ${branding.theme ? brand.branded : ""}`}
      style={brandStyle(branding.theme)}
      data-theme={theme}
      data-v6-root=""
    >
      <main className={styles.shell}>
        <div className={styles.card} data-testid="invite-landing">
          {branding.invitePhotoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={branding.invitePhotoUrl} alt="" className={styles.photo} />
          )}
          {branding.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={branding.logoUrl} alt="" className={styles.logo} />
          ) : (
            !branding.invitePhotoUrl && <LogoMark className={styles.logo} />
          )}
          <h1 className={styles.heading}>
            {branding.brandName ? ti("heading", { brand: branding.brandName }) : ti("headingNoName")}
          </h1>
          <p className={styles.welcome}>{branding.welcomeText || ti("defaultWelcome")}</p>
          {viewer === "guest" && (
            <>
              <Link href="/prihlasenie#register" className={styles.cta} data-testid="invite-cta">
                {ti("cta")}
              </Link>
              <p className={styles.steps}>{ti("steps")}</p>
              <p className={styles.loginRow}>
                {ti("haveAccount")}{" "}
                <Link href="/prihlasenie" className={styles.login}>
                  {ti("login")}
                </Link>
              </p>
            </>
          )}
          {viewer === "clientFree" && (
            // pozvánka je v cookie (middleware) → karta „Pripojiť sa“ na domovskej obrazovke portálu
            <>
              <Link href="/portal" className={styles.cta} data-testid="invite-cta-join">
                {ti("joinCta")}
              </Link>
              <p className={styles.steps}>{ti("joinHint")}</p>
            </>
          )}
          {viewer === "clientHasTrainer" && (
            <>
              <p className={styles.steps} data-testid="invite-has-trainer">{ti("hasTrainer")}</p>
              <Link href="/portal/profil" className={styles.cta} data-testid="invite-cta-profile">
                {ti("hasTrainerLink")}
              </Link>
            </>
          )}
          {viewer === "trainer" && (
            <>
              <p className={styles.steps} data-testid="invite-is-trainer">{ti("isTrainer")}</p>
              <Link href="/dashboard" className={styles.cta} data-testid="invite-cta-dashboard">
                {ti("isTrainerLink")}
              </Link>
            </>
          )}
          <p className={styles.powered}>{t("poweredBy")}</p>
        </div>
      </main>
    </div>
  );
}
