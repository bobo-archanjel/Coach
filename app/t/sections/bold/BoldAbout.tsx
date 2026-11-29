import { getTranslations } from "next-intl/server";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./bold.module.css";
import { BoldLabel } from "./shared";

/* O mne Bold: pás špecializácií (marquee) a pod ním dvojstĺpec — mono nadpis „(01) O MNE“ a veľký text bio.
   Marquee je dekorácia (aria-hidden, druhá kópia pre plynulú slučku); čítačky dostanú obyčajný zoznam. Pri
   prefers-reduced-motion je pás statický a zalomený. Bez bio ostane len pás, bez špecializácií len text. */
export async function BoldAbout({ page, n }: { page: PublicPageData; n: number }) {
  const t = await getTranslations("publicPage");
  const specs = page.specializations;
  // aspoň ~8 slov v jednej polovici slučky, aby pás vyplnil aj široký displej pri 1-2 špecializáciách
  const set = specs.length > 0 ? Array.from({ length: Math.ceil(8 / specs.length) }, () => specs).flat() : [];
  return (
    <section id={SECTION_ANCHOR.about} className={styles.section} aria-label={page.bio ? undefined : t("sections.specializations")} aria-labelledby={page.bio ? "h-about" : undefined} data-kind="about" data-variant="bold">
      {specs.length > 0 && (
        <>
          <ul className={styles.srOnly} aria-label={t("sections.specializations")}>
            {specs.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <div className={styles.marquee} aria-hidden="true">
            <div className={styles.marqueeTrack}>
              {[0, 1].map((copy) => (
                <ul key={copy} className={styles.marqueeSet} data-copy={copy}>
                  {set.map((s, i) => (
                    <li key={`${i}-${s}`} data-dup={i >= specs.length ? "" : undefined}>
                      {s}
                    </li>
                  ))}
                </ul>
              ))}
            </div>
          </div>
        </>
      )}
      {page.bio && (
        <div className={`${styles.wrap} ${styles.twoCol}`}>
          <BoldLabel n={n} id="h-about" text={t("nav.about")} />
          <p className={styles.bio} data-long={page.bio.length > 520 ? "" : undefined}>
            {page.bio}
          </p>
        </div>
      )}
    </section>
  );
}
