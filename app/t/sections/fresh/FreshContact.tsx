import { getTranslations } from "next-intl/server";
import { siteUrl } from "@/lib/site";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import { LeadForm } from "../../LeadForm";
import styles from "./fresh.module.css";
import { GlobeIcon, PinIcon } from "../shared";

/* Kontakt Fresh: jedna veľká zaoblená karta. Vľavo „Poďme sa spoznať.“, krátky text a miesto / online ako čipy,
   vpravo ten istý LeadForm so zaoblenými svetlými poľami (vzhľad formulára je v leadForm.module.css). */
export async function FreshContact({ page, preview }: { page: PublicPageData; preview: boolean }) {
  const t = await getTranslations("publicPage");
  return (
    <section id={SECTION_ANCHOR.contact} className={styles.section} aria-labelledby="h-contact" data-kind="contact" data-variant="fresh">
      <div className={styles.wrap}>
        <div className={styles.contactCard}>
          <div className={styles.contactInfo}>
            <h2 id="h-contact" className={styles.contactTitle}>
              {t("fresh.contactTitle")}
            </h2>
            <p className={styles.lead}>{t("fresh.contactLead")}</p>
            {(page.location || page.online) && (
              <ul className={`${styles.chips} ${styles.chipsWhite}`} aria-label={t("hero.locationLabel")}>
                {page.location && (
                  <li>
                    <PinIcon />
                    {page.location}
                  </li>
                )}
                {page.online && (
                  <li>
                    <GlobeIcon />
                    {t("hero.online")}
                  </li>
                )}
              </ul>
            )}
          </div>
          <div className={styles.contactForm}>
            <LeadForm handle={page.handle} disabled={preview} privacyHref={`${siteUrl()}/ochrana-sukromia`} services={page.services.map((s) => ({ name: s.name, price: s.priceText }))} />
          </div>
        </div>
      </div>
    </section>
  );
}
