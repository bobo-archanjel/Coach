import { getTranslations } from "next-intl/server";
import { siteUrl } from "@/lib/site";
import { EXTERNAL_REL, SOCIAL_KINDS } from "@/lib/publicPage/socials";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import { LeadForm } from "../../LeadForm";
import styles from "./editorial.module.css";

/* Kontakt Editorial: ako list. Nadpis „Napíš mi pár riadkov.“, krátky text, miesto a siete ako textové odkazy;
   formulár (ten istý LeadForm) leží na papieri s podčiarknutými poľami. */
export async function EditorialContact({ page, preview }: { page: PublicPageData; preview: boolean }) {
  const t = await getTranslations("publicPage");
  const socials = SOCIAL_KINDS.filter((k) => page.socials[k]);
  const where = [page.location, page.online ? t("hero.online") : ""].filter(Boolean);
  return (
    <section id={SECTION_ANCHOR.contact} className={styles.section} aria-labelledby="h-contact" data-kind="contact" data-variant="editorial">
      <div className={`${styles.wrap} ${styles.letter}`}>
        <div className={styles.letterInfo}>
          <h2 id="h-contact" className={styles.contactTitle}>
            {t("editorial.contactTitle")}
          </h2>
          <p className={styles.lead}>{t("editorial.contactLead")}</p>
          {where.length > 0 && (
            <p className={styles.caps}>
              <span className={styles.srOnly}>{t("hero.locationLabel")}: </span>
              {where.join(" · ")}
            </p>
          )}
          {socials.length > 0 && (
            <ul className={styles.socials} aria-label={t("contact.follow")}>
              {socials.map((k) => (
                <li key={k}>
                  <a href={page.socials[k]} target="_blank" rel={EXTERNAL_REL} className={styles.textLink}>
                    {t(`social.${k}`)}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={styles.sheet}>
          <LeadForm handle={page.handle} disabled={preview} privacyHref={`${siteUrl()}/ochrana-sukromia`} services={page.services.map((s) => ({ name: s.name, price: s.priceText }))} />
        </div>
      </div>
    </section>
  );
}
