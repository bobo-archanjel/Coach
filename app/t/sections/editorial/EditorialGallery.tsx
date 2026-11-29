import { getTranslations } from "next-intl/server";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./editorial.module.css";

/* Galéria Editorial: asymetrická redakčná mriežka (rôzne pomery strán a posuny, vzor sa opakuje po šiestich fotkách)
   s popiskami „Obr. 1“. Na úzkej obrazovke jeden stĺpec so striedavou šírkou. */
export async function EditorialGallery({ page }: { page: PublicPageData }) {
  const t = await getTranslations("publicPage");
  return (
    <section id={SECTION_ANCHOR.gallery} className={styles.section} aria-labelledby="h-gallery" data-kind="gallery" data-variant="editorial">
      <div className={styles.wrap}>
        <h2 id="h-gallery" className={styles.h2}>
          {t("nav.gallery")}
        </h2>
        <ul className={styles.gallery}>
          {page.galleryUrls.map((url, i) => (
            <li key={url} className={styles.plate} data-i={i % 6}>
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt={t("galleryAlt", { n: i + 1, name: page.displayName })} width={700} height={700} loading="lazy" decoding="async" />
                <figcaption className={styles.caps}>{t("editorial.figure", { n: i + 1 })}</figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
