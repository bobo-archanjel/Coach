import { getTranslations } from "next-intl/server";
import { BrandLogo } from "@/app/components/BrandLogo";
import { SECTION_ANCHOR, type SectionSpec } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./editorial.module.css";

/* Hlavička Editorial: meno (alebo logo) vľavo, odkazy na existujúce sekcie vpravo, tenká linka pod nimi.
   Na úzkej obrazovke len meno a „Kontakt“ (sekcie sú pod sebou, odkazy netreba). */
export async function EditorialNav({ page, sections }: { page: PublicPageData; sections: SectionSpec[] }) {
  const t = await getTranslations("publicPage");
  const hasLogo = !!(page.logoUrl || page.logoDarkUrl);
  const links = sections.flatMap((s) => (s.kind === "hero" || s.kind === "contact" ? [] : [{ href: `#${SECTION_ANCHOR[s.kind]}`, label: t(`nav.${s.kind}`) }]));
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
              <li key={l.href} className={styles.navSection}>
                <a href={l.href}>{l.label}</a>
              </li>
            ))}
            <li>
              <a href={`#${SECTION_ANCHOR.contact}`} className={styles.navContact}>
                {t("nav.contact")}
              </a>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
