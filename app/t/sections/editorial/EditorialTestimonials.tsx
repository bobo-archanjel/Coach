import { getTranslations } from "next-intl/server";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./editorial.module.css";

/* Referencie Editorial: veľké vytiahnuté citáty kurzívou serifom s veľkými úvodzovkami a menom v kapitálkach;
   zarovnanie sa pri viacerých referenciách strieda (párne sú posunuté doprava). Poznámka „Referencie zadal tréner.“ ostáva. */
export async function EditorialTestimonials({ page }: { page: PublicPageData }) {
  const t = await getTranslations("publicPage");
  return (
    <section id={SECTION_ANCHOR.testimonials} className={styles.section} aria-labelledby="h-testimonials" data-kind="testimonials" data-variant="editorial">
      <div className={styles.wrap}>
        <h2 id="h-testimonials" className={styles.h2}>
          {t("nav.testimonials")}
        </h2>
        <ul className={styles.tstList}>
          {page.testimonials.map((r, i) => (
            <li key={`${i}-${r.author}`} className={styles.tstItem} data-side={i % 2 === 0 ? "l" : "r"}>
              <figure className={styles.tst}>
                <span className={styles.qmark} aria-hidden="true">
                  {"„"}
                </span>
                <blockquote className={styles.quote} data-long={r.body.length > 200 ? "" : undefined}>
                  {r.body}
                </blockquote>
                <figcaption className={styles.caps}>{r.author}</figcaption>
              </figure>
            </li>
          ))}
        </ul>
        <p className={styles.note}>{t("sections.testimonialsNote")}</p>
      </div>
    </section>
  );
}
