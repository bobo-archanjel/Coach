import { getTranslations } from "next-intl/server";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./fresh.module.css";
import { initial } from "../shared";

/* Referencie Fresh: kartičky v murovanom (masonry) stĺpcovom rozložení, citát a meno s iniciálovým kolieskom.
   Poznámka „Referencie zadal tréner.“ ostáva. */
export async function FreshTestimonials({ page }: { page: PublicPageData }) {
  const t = await getTranslations("publicPage");
  return (
    <section id={SECTION_ANCHOR.testimonials} className={styles.section} aria-labelledby="h-testimonials" data-kind="testimonials" data-variant="fresh">
      <div className={styles.wrap}>
        <h2 id="h-testimonials" className={styles.h2}>
          {t("nav.testimonials")}
        </h2>
        <ul className={styles.tstList}>
          {page.testimonials.map((r, i) => (
            <li key={`${i}-${r.author}`} className={styles.tstItem}>
              <figure className={`${styles.card} ${styles.tst}`}>
                <blockquote className={styles.quote}>{r.body}</blockquote>
                <figcaption className={styles.tstWho}>
                  <span className={styles.avatar} aria-hidden="true">
                    {initial(r.author)}
                  </span>
                  <span>{r.author}</span>
                </figcaption>
              </figure>
            </li>
          ))}
        </ul>
        <p className={styles.note}>{t("sections.testimonialsNote")}</p>
      </div>
    </section>
  );
}
