import { getTranslations } from "next-intl/server";
import { BrandLogo } from "@/app/components/BrandLogo";
import { SECTION_ANCHOR, type SectionSpec } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./bold.module.css";
import { BoldNavMenu } from "./BoldNavMenu";

/* Horná lišta Bold: meno / logo vľavo, mono odkazy na existujúce sekcie, vpravo „Napíš mi“ (#kontakt).
   Na úzkej obrazovke je meno, tlačidlo menu (BoldNavMenu, rozbaľovací zoznam kotiev) a „Napíš mi“. */
export async function BoldNav({ page, sections }: { page: PublicPageData; sections: SectionSpec[] }) {
  const t = await getTranslations("publicPage");
  const hasLogo = !!(page.logoUrl || page.logoDarkUrl);
  const links = sections.flatMap((s) => (s.kind === "hero" ? [] : [{ href: `#${SECTION_ANCHOR[s.kind]}`, label: t(`nav.${s.kind}`) }]));
  return (
    <header className={styles.nav}>
      <div className={`${styles.wrap} ${styles.navInner}`}>
        <a href="#top" className={styles.brand}>
          {hasLogo && (
            <span className={styles.brandLogo}>
              <BrandLogo src={page.logoUrl} darkSrc={page.logoDarkUrl} />
            </span>
          )}
          <span className={styles.brandName}>{page.displayName}</span>
        </a>
        <nav aria-label={t("nav.label")} className={styles.navLinks}>
          <ul>
            {links.map((l) => (
              <li key={l.href}>
                <a href={l.href}>{l.label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <BoldNavMenu links={links} label={t("nav.menu")} navLabel={t("nav.label")} />
        <a href={`#${SECTION_ANCHOR.contact}`} className={`${styles.btn} ${styles.btnPrimary} ${styles.navCta}`}>
          {t("bold.write")}
        </a>
      </div>
    </header>
  );
}
