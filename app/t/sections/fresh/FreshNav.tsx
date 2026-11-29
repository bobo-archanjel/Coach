import { getTranslations } from "next-intl/server";
import { BrandLogo } from "@/app/components/BrandLogo";
import { SECTION_ANCHOR, type SectionSpec } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import { FreshNavMenu } from "./FreshNavMenu";
import styles from "./fresh.module.css";

/* Lišta Fresh: plávajúca biela „pill“ lišta (meno alebo logo, odkazy na existujúce sekcie, tlačidlo „Napíš mi“).
   Na úzkej obrazovke zostane meno (zalomí sa, neorezáva), tlačidlo menu (FreshNavMenu) a „Napíš mi“. */
export async function FreshNav({ page, sections }: { page: PublicPageData; sections: SectionSpec[] }) {
  const t = await getTranslations("publicPage");
  const hasLogo = !!(page.logoUrl || page.logoDarkUrl);
  const links = sections.flatMap((s) => (s.kind === "hero" || s.kind === "contact" ? [] : [{ href: `#${SECTION_ANCHOR[s.kind]}`, label: t(`nav.${s.kind}`) }]));
  return (
    <header className={styles.navWrap}>
      <div className={styles.nav}>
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
        <FreshNavMenu links={links} label={t("nav.menu")} navLabel={t("nav.label")} />
        <a href={`#${SECTION_ANCHOR.contact}`} className={`${styles.btn} ${styles.btnPrimary} ${styles.navCta}`}>
          {t("fresh.write")}
        </a>
      </div>
    </header>
  );
}
