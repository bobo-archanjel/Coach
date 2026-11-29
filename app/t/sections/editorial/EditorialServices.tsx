import { getTranslations } from "next-intl/server";
import { splitPrice } from "@/lib/publicPage/pricing";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./editorial.module.css";
import { ServicePick } from "../ServicePick";
import { roman } from "./shared";

/* Služby Editorial: „Obsah čísla“. Rímske poradie, názov serifom, bodkovaná vodiaca linka a cena vpravo, popis pod tým
   a textový odkaz „Mám záujem“ (→ #kontakt + výber služby vo formulári). Najobľúbenejšia má kapitálkový štítok. */
export async function EditorialServices({ page }: { page: PublicPageData }) {
  const t = await getTranslations("publicPage");
  return (
    <section id={SECTION_ANCHOR.services} className={styles.section} aria-labelledby="h-services" data-kind="services" data-variant="editorial">
      <div className={styles.wrap}>
        <h2 id="h-services" className={styles.h2}>
          {t("nav.services")}
        </h2>
        <ol className={styles.toc}>
          {page.services.map((s, i) => {
            const price = splitPrice(s.priceText);
            return (
              <li key={`${i}-${s.name}`} className={styles.tocItem} data-featured={s.featured ? "" : undefined}>
                <span className={styles.tocNum} aria-hidden="true">
                  {roman(i + 1)}
                </span>
                <div className={styles.tocBody}>
                  <div className={styles.tocLine}>
                    <h3 className={styles.tocName}>{s.name}</h3>
                    {price.amount && (
                      <>
                        <span className={styles.leader} aria-hidden="true" />
                        <p className={styles.tocPrice}>
                          {price.amount}
                          {price.per && <span className={styles.tocPer}> {price.per}</span>}
                        </p>
                      </>
                    )}
                  </div>
                  {s.featured && <p className={styles.tag}>{t("pricing.featured")}</p>}
                  {s.description && <p className={styles.tocDesc}>{s.description}</p>}
                  <ServicePick name={s.name} className={styles.textLink} aria-label={t("serviceCtaLabel", { name: s.name })}>
                    {t("serviceCta")}
                  </ServicePick>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
