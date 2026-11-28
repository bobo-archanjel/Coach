import { getTranslations } from "next-intl/server";
import { descriptionPoints, splitPrice } from "@/lib/publicPage/pricing";
import { SECTION_ANCHOR, type SectionSpec } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "../site.module.css";
import { ServicePick } from "./ServicePick";
import { ArrowIcon, CheckIcon, Section, StarIcon } from "./shared";

/* Služby a ceny. Jedno značkovanie, vzhľad podľa variantu: cards (základné cenníkové karty), numbered (šport,
   číslované), list (minimal, elegantný cenník), soft (wellness, mäkké karty). Cena je text od trénera (nič sa nepočíta).
   „Mám záujem“ (ServicePick) vedie na formulár a vyberie v ňom službu; zvýraznená služba má data-featured.
   Variant „pricing“ (klasik) má vlastné značkovanie cenníka, ktorý predáva — viď Pricing nižšie. */
export async function Services({ page, spec, band }: { page: PublicPageData; spec: SectionSpec; band: "base" | "alt" }) {
  if (page.services.length === 0) return null;
  if (spec.variant === "pricing") return <Pricing page={page} spec={spec} band={band} />;
  const t = await getTranslations("publicPage");
  return (
    <Section id={SECTION_ANCHOR.services} kind="services" variant={spec.variant} band={band} title={t("sections.services")} eyebrow={t("eyebrow.services")}>
      <ul className={styles.svcList} data-count={page.services.length}>
        {page.services.map((s, i) => (
          <li key={`${i}-${s.name}`} className={styles.svc} data-featured={s.featured ? "" : undefined}>
            <span className={styles.svcNum} aria-hidden="true">
              {String(i + 1).padStart(2, "0")}
            </span>
            <h3 className={styles.svcName}>{s.name}</h3>
            {s.priceText && <p className={styles.svcPrice}>{s.priceText}</p>}
            {s.description && <p className={styles.svcDesc}>{s.description}</p>}
            <ServicePick name={s.name} className={styles.svcLink} aria-label={t("serviceCtaLabel", { name: s.name })}>
              {t("serviceCta")}
              <ArrowIcon />
            </ServicePick>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Dlhá „suma“ (napr. „od 1 200 € za 3 mesiace“) dostane menšie písmo, aby sa v úzkej karte pekne zalomila. */
const LONG_AMOUNT = 13;

/* Cenník (variant „pricing“): úvod pod nadpisom, karta na službu v poradí trénera — názov, veľká cena (jednotka za
   lomkou menšia), popis ako body so ✓ (2+ riadky) alebo krátky odsek a tlačidlo „Chcem toto“, ktoré vyberie službu vo
   formulári. Zvýraznená služba má štítok „Najobľúbenejšia“ (text, nielen farba) a plné tlačidlo. Pod kartami odkaz
   „Nevieš si vybrať? Napíš mi“ na formulár. Rozloženie 1 / 2 / 3 stĺpce podľa šírky kontajnera rieši CSS. */
async function Pricing({ page, spec, band }: { page: PublicPageData; spec: SectionSpec; band: "base" | "alt" }) {
  const t = await getTranslations("publicPage");
  return (
    <Section
      id={SECTION_ANCHOR.services}
      kind="services"
      variant={spec.variant}
      band={band}
      title={t("sections.services")}
      eyebrow={t("eyebrow.services")}
      lead={t("pricing.intro")}
    >
      <ul className={styles.plans} data-count={page.services.length}>
        {page.services.map((s, i) => {
          const price = splitPrice(s.priceText);
          const points = descriptionPoints(s.description);
          return (
            <li key={`${i}-${s.name}`} className={styles.plan} data-featured={s.featured ? "" : undefined}>
              <div className={styles.planBody}>
                <h3 className={styles.planName}>{s.name}</h3>
                {s.featured && (
                  <p className={styles.planBadge}>
                    <StarIcon />
                    {t("pricing.featured")}
                  </p>
                )}
                {price.amount && (
                  <p className={styles.planPrice} data-long={price.amount.length > LONG_AMOUNT ? "" : undefined}>
                    <span className={styles.planAmount}>{price.amount}</span>
                    {/* medzera pre čítačky a kopírovanie („35 € / hodina“); vo flex rozložení sa nevykreslí */}
                    {price.per && " "}
                    {price.per && <span className={styles.planPer}>{price.per}</span>}
                  </p>
                )}
                {points ? (
                  <ul className={styles.planPoints}>
                    {points.map((line, j) => (
                      <li key={j}>
                        <span className={styles.planCheck}>
                          <CheckIcon />
                        </span>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  s.description && <p className={styles.planDesc}>{s.description}</p>
                )}
              </div>
              <ServicePick name={s.name} className={styles.planCta} aria-label={t("pricing.ctaLabel", { name: s.name })}>
                {t("pricing.cta")}
                <ArrowIcon />
              </ServicePick>
            </li>
          );
        })}
      </ul>
      <p className={styles.plansHelp}>
        {t("pricing.help")}{" "}
        <a href={`#${SECTION_ANCHOR.contact}`}>
          {t("pricing.helpLink")}
          <ArrowIcon />
        </a>
      </p>
    </Section>
  );
}
