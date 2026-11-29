import { getTranslations } from "next-intl/server";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./bold.module.css";
import { BoldLabel } from "./shared";

/* Referencie Bold: veľké citáty, meno v mono. Poznámka „Referencie zadal tréner.“ ostáva (píše ich tréner). */
export async function BoldTestimonials({ page, n }: { page: PublicPageData; n: number }) {
  const t = await getTranslations("publicPage");
  return (
    <section id={SECTION_ANCHOR.testimonials} className={styles.section} aria-labelledby="h-testimonials" data-kind="testimonials" data-variant="bold">
      <div className={styles.wrap}>
        <BoldLabel n={n} id="h-testimonials" text={t("nav.testimonials")} />
        <ul className={styles.tstList}>
          {page.testimonials.map((r, i) => (
            <li key={`${i}-${r.author}`}>
              <figure className={styles.tst}>
                <blockquote className={styles.quote} data-long={r.body.length > 240 ? "" : undefined}>
                  {r.body}
                </blockquote>
                <figcaption className={styles.author}>{r.author}</figcaption>
              </figure>
            </li>
          ))}
        </ul>
        <p className={styles.note}>{t("sections.testimonialsNote")}</p>
      </div>
    </section>
  );
}
