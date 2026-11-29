import { getTranslations } from "next-intl/server";
import { splitPrice } from "@/lib/publicPage/pricing";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./bold.module.css";
import { ServicePick } from "../ServicePick";
import { ArrowIcon } from "../shared";
import { BoldLabel } from "./shared";

/* Služby Bold: číslovaný zoznam s tenkými linkami. Názov veľký, popis menší, cena vpravo (jednotka za lomkou menšia).
   Celý riadok je klikací (roztiahnutý odkaz „Mám záujem“ → #kontakt + výber služby vo formulári); na hover sa riadok
   invertuje (transform pseudo-vrstvy + farba textu). Najobľúbenejšia = štítok v akcente (text, nielen farba). */
export async function BoldServices({ page, n }: { page: PublicPageData; n: number }) {
  const t = await getTranslations("publicPage");
  return (
    <section id={SECTION_ANCHOR.services} className={styles.section} aria-labelledby="h-services" data-kind="services" data-variant="bold">
      <div className={styles.wrap}>
        <BoldLabel n={n} id="h-services" text={t("nav.services")} />
        <ul className={styles.svcList}>
          {page.services.map((s, i) => {
            const price = splitPrice(s.priceText);
            return (
              <li key={`${i}-${s.name}`} className={styles.svc} data-featured={s.featured ? "" : undefined}>
                <span className={styles.svcNum} aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className={styles.svcMain}>
                  {s.featured && <p className={styles.svcBadge}>{t("pricing.featured")}</p>}
                  <h3 className={styles.svcName}>{s.name}</h3>
                  {s.description && <p className={styles.svcDesc}>{s.description}</p>}
                </div>
                {price.amount && (
                  <p className={styles.svcPrice}>
                    <span className={styles.svcAmount}>{price.amount}</span>
                    {price.per && " "}
                    {price.per && <span className={styles.svcPer}>{price.per}</span>}
                  </p>
                )}
                <ServicePick name={s.name} className={styles.svcPick} aria-label={t("serviceCtaLabel", { name: s.name })}>
                  {t("serviceCta")}
                  <ArrowIcon />
                </ServicePick>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
