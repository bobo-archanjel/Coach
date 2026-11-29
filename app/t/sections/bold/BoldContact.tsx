import { getTranslations } from "next-intl/server";
import { siteUrl } from "@/lib/site";
import { EXTERNAL_REL, SOCIAL_KINDS } from "@/lib/publicPage/socials";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import { LeadForm } from "../../LeadForm";
import styles from "./bold.module.css";

/* Kontakt Bold: obrovský nadpis „Poďme na to.“, pod ním vľavo krátky text, miesto / online a siete ako mono odkazy,
   vpravo ten istý LeadForm (rovnaká akcia, honeypot, Turnstile, výber služby) v tmavom štýle (leadForm.module.css). */
export async function BoldContact({ page, preview, n }: { page: PublicPageData; preview: boolean; n: number }) {
  const t = await getTranslations("publicPage");
  const socials = SOCIAL_KINDS.filter((k) => page.socials[k]);
  return (
    <section id={SECTION_ANCHOR.contact} className={styles.section} aria-labelledby="h-contact" data-kind="contact" data-variant="bold">
      <div className={styles.wrap}>
        <h2 id="h-contact" className={styles.contactTitle}>
          <span className={styles.srOnly}>({String(n).padStart(2, "0")}) </span>
          {t("bold.contactTitle")}
        </h2>
        <div className={styles.contactGrid}>
          <div className={styles.contactInfo}>
            <p className={styles.lead}>{t("contact.lead")}</p>
            {(page.location || page.online) && (
              <ul className={styles.infoList}>
                {page.location && (
                  <li>
                    <span className={styles.srOnly}>{t("hero.locationLabel")}: </span>
                    {page.location}
                  </li>
                )}
                {page.online && <li>{t("hero.online")}</li>}
              </ul>
            )}
            {socials.length > 0 && (
              <ul className={styles.socials} aria-label={t("contact.follow")}>
                {socials.map((k) => (
                  <li key={k}>
                    <a href={page.socials[k]} target="_blank" rel={EXTERNAL_REL}>
                      {t(`social.${k}`)}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className={styles.form}>
            <LeadForm handle={page.handle} disabled={preview} privacyHref={`${siteUrl()}/ochrana-sukromia`} services={page.services.map((s) => ({ name: s.name, price: s.priceText }))} />
          </div>
        </div>
      </div>
    </section>
  );
}
