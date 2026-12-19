import { cookies } from "next/headers";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getMyClient, getUser } from "@/lib/supabase/server";
import { loadBrandingByInviteSlug } from "@/lib/branding/server";
import { INVITE_COOKIE, LEAD_INVITE_COOKIE, parseInviteCookie, parseLeadInviteCookie } from "@/lib/invite/pending";
import { lookupLeadInvite } from "@/lib/publicPage/leadInviteServer";
import { InviteCard } from "./InviteCard";
import styles from "./portal.module.css";

/* Domovská obrazovka portálu: ak si klient bez trénera prišiel cez odkaz pozvánky (cookie
   `fp_invite`, nastavuje middleware), ponúkne mu „Pripojiť sa“. Karta sa ukáže len keď odkaz
   ešte ukazuje na platnú pozývaciu stránku (značka Business) a klient nemá trénera; inak nič
   (cookie ostane a vyprší, nič sa nedeje). Spárovanie robí až claimInviteAction.
   Osobná pozvánka záujemcu (cookie `fp_lead_invite`, 0104): karta s odkazom späť na /pozvanka/z/<token>, kde sa pripojenie
   potvrdí kliknutím (token platí, len kým je odkaz platný — overuje sa tu aj v DB). */
export async function InvitePrompt() {
  const store = await cookies();
  const slug = parseInviteCookie(store.get(INVITE_COOKIE)?.value);
  const leadToken = parseLeadInviteCookie(store.get(LEAD_INVITE_COOKIE)?.value);
  if (!slug && !leadToken) return null;

  const {
    data: { user },
  } = await getUser();
  if (!user) return null;

  const { data: client } = await getMyClient(user.id);
  if (client?.trainer_id) return null;

  if (slug) {
    const branding = await loadBrandingByInviteSlug(slug);
    if (branding) return <InviteCard brandName={branding.brandName || null} />;
  }

  if (leadToken && (await lookupLeadInvite(leadToken))) {
    const t = await getTranslations("branding.leadInvite");
    return (
      <section className={styles.inviteCard} role="region" aria-label={t("cardTitle")} data-testid="lead-invite-card">
        <p className={styles.inviteCardTitle}>{t("cardTitle")}</p>
        <p className={styles.inviteCardText}>{t("cardText")}</p>
        <div className={styles.inviteCardActions}>
          <Link href={`/pozvanka/z/${leadToken}`} className="btn btn-primary" data-testid="lead-invite-card-cta">
            {t("cardCta")}
          </Link>
        </div>
      </section>
    );
  }
  return null;
}
