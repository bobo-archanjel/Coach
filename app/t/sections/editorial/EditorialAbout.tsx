import { getTranslations } from "next-intl/server";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./editorial.module.css";

/* O mne Editorial: rozloženie „článok“. Vľavo nadpis a „Zameranie“ (špecializácie ako zoznam s tenkými linkami),
   vpravo bio, ktorého prvé písmeno je iniciála (drop cap) a pri dlhom texte sa láme do dvoch stĺpcov. */
export async function EditorialAbout({ page }: { page: PublicPageData }) {
  const t = await getTranslations("publicPage");
  const specs = page.specializations;
  return (
    <section id={SECTION_ANCHOR.about} className={styles.section} aria-labelledby="h-about" data-kind="about" data-variant="editorial">
      <div className={`${styles.wrap} ${styles.article}`} data-solo={page.bio && specs.length > 0 ? undefined : ""}>
        <div className={styles.articleHead}>
          <h2 id="h-about" className={styles.h2}>
            {t("nav.about")}
          </h2>
          {specs.length > 0 && (
            <div className={styles.focus}>
              <p className={styles.caps}>{t("editorial.focus")}</p>
              <ul className={styles.focusList}>
                {specs.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
        {page.bio && (
          <p className={styles.bio} data-long={page.bio.length > 560 ? "" : undefined}>
            {page.bio}
          </p>
        )}
      </div>
    </section>
  );
}
