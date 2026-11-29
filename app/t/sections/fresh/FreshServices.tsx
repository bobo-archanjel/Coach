import { getTranslations } from "next-intl/server";
import { descriptionPoints, splitPrice } from "@/lib/publicPage/pricing";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./fresh.module.css";
import { CheckIcon, StarIcon } from "../shared";
import { ServicePick } from "../ServicePick";

/* Služby Fresh: jemné sivé karty vedľa seba (na úzkej obrazovke pod sebou): názov, cena veľkým písmom (jednotka za lomkou
   menšie), popis (viac riadkov = body s fajkou) a tlačidlo „Mám záujem“. Najobľúbenejšia má akcentový štítok a jemné
   tónované pozadie so svetlým tieňom, bez hrubého okraja. */
export async function FreshServices({ page }: { page: PublicPageData }) {
  const t = await getTranslations("publicPage");
  return (
    <section id={SECTION_ANCHOR.services} className={styles.section} aria-labelledby="h-services" data-kind="services" data-variant="fresh">
      <div className={styles.wrap}>
        <h2 id="h-services" className={styles.h2}>
          {t("nav.services")}
        </h2>
        <ul className={styles.svcGrid}>
          {page.services.map((s, i) => {
            const price = splitPrice(s.priceText);
            const points = descriptionPoints(s.description);
            return (
              <li key={`${i}-${s.name}`} className={styles.svc} data-featured={s.featured ? "" : undefined}>
                {s.featured && (
                  <p className={styles.badge}>
                    <StarIcon />
                    {t("pricing.featured")}
                  </p>
                )}
                <h3 className={styles.svcName}>{s.name}</h3>
                {price.amount && (
                  <p className={styles.price}>
                    <span className={styles.amount}>{price.amount}</span>
                    {price.per && <span className={styles.per}>{price.per}</span>}
                  </p>
                )}
                {points ? (
                  <ul className={styles.points}>
                    {points.map((p) => (
                      <li key={p}>
                        <CheckIcon />
                        <span>{p}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  s.description && <p className={styles.svcDesc}>{s.description}</p>
                )}
                <ServicePick name={s.name} className={`${styles.btn} ${s.featured ? styles.btnPrimary : styles.btnWhite} ${styles.svcCta}`} aria-label={t("serviceCtaLabel", { name: s.name })}>
                  {t("serviceCta")}
                </ServicePick>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
