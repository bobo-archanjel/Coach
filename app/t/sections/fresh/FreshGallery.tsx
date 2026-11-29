import { getTranslations } from "next-intl/server";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./fresh.module.css";

/* Galéria Fresh: zaoblené dlaždice. Na šírke mriežka, na úzkej obrazovke vodorovný posun so scroll-snap
   (zoznam je fokusovateľný, aby sa dal posúvať šípkami). */
export async function FreshGallery({ page }: { page: PublicPageData }) {
  const t = await getTranslations("publicPage");
  return (
    <section id={SECTION_ANCHOR.gallery} className={styles.section} aria-labelledby="h-gallery" data-kind="gallery" data-variant="fresh">
      <div className={styles.wrap}>
        <h2 id="h-gallery" className={styles.h2}>
          {t("nav.gallery")}
        </h2>
      </div>
      <ul className={styles.gallery} tabIndex={0} aria-label={t("nav.gallery")}>
        {page.galleryUrls.map((url, i) => (
          <li key={url} className={styles.tile}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={t("galleryAlt", { n: i + 1, name: page.displayName })} width={700} height={875} loading="lazy" decoding="async" />
          </li>
        ))}
      </ul>
    </section>
  );
}
