import { getTranslations } from "next-intl/server";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./bold.module.css";
import { BoldLabel } from "./shared";

/* Galéria Bold: čiernobiela mriežka (prvá fotka veľká), na hover (len myš) sa fotka zafarbí a mierne zväčší. */
export async function BoldGallery({ page, n }: { page: PublicPageData; n: number }) {
  const t = await getTranslations("publicPage");
  return (
    <section id={SECTION_ANCHOR.gallery} className={styles.section} aria-labelledby="h-gallery" data-kind="gallery" data-variant="bold">
      <div className={styles.wrap}>
        <BoldLabel n={n} id="h-gallery" text={t("nav.gallery")} />
        <ul className={styles.gallery} data-count={Math.min(page.galleryUrls.length, 6)}>
          {page.galleryUrls.map((url, i) => (
            <li key={url}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={t("galleryAlt", { n: i + 1, name: page.displayName })} width={700} height={700} loading="lazy" decoding="async" />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
