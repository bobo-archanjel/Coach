import { getTranslations } from "next-intl/server";
import { EXTERNAL_REL, SOCIAL_KINDS } from "@/lib/publicPage/socials";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./fresh.module.css";
import { GlobeIcon, PinIcon, SocialIcon } from "../shared";

/* O mne Fresh: bento mriežka. Karty sa vykreslia len, keď majú dáta (bio, fotka, špecializácie, miesto / online, siete),
   takže v mriežke nie sú prázdne bunky. Na šírke sú dva stĺpce (vľavo bio + zameranie + miesto, vpravo fotka + siete),
   na úzkej obrazovke jeden stĺpec v poradí bio, fotka, zameranie, miesto, siete (stĺpce majú display: contents + order). */
export async function FreshAbout({ page }: { page: PublicPageData }) {
  const t = await getTranslations("publicPage");
  const specs = page.specializations;
  const socials = SOCIAL_KINDS.filter((k) => page.socials[k]);
  const hasWhere = !!page.location || page.online;
  const hasRight = !!page.photoUrl || socials.length > 0;
  return (
    <section id={SECTION_ANCHOR.about} className={styles.section} aria-labelledby="h-about" data-kind="about" data-variant="fresh">
      <div className={styles.wrap}>
        <h2 id="h-about" className={styles.h2}>
          {t("nav.about")}
        </h2>
        <div className={styles.bento} data-solo={hasRight ? undefined : ""}>
          <div className={styles.bentoCol}>
            {page.bio && (
              <article className={`${styles.card} ${styles.bioCard}`} data-o="1">
                <p className={styles.bio}>{page.bio}</p>
              </article>
            )}
            {(specs.length > 0 || hasWhere) && (
              <div className={styles.pair}>
                {specs.length > 0 && (
                  <section className={`${styles.card} ${styles.smallCard}`} data-o="3" aria-label={t("fresh.focus")}>
                    <h3 className={styles.cardLabel}>{t("fresh.focus")}</h3>
                    <ul className={styles.tags}>
                      {specs.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </section>
                )}
                {hasWhere && (
                  <section className={`${styles.card} ${styles.smallCard}`} data-o="4" aria-label={t("fresh.where")}>
                    <h3 className={styles.cardLabel}>{t("fresh.where")}</h3>
                    {page.location && (
                      <p className={styles.whereMain}>
                        <PinIcon />
                        {page.location}
                      </p>
                    )}
                    {page.online && (
                      <p className={styles.whereSub}>
                        <GlobeIcon />
                        {t("hero.online")}
                      </p>
                    )}
                  </section>
                )}
              </div>
            )}
          </div>
          {hasRight && (
            <div className={styles.bentoCol}>
              {page.photoUrl && (
                <figure className={`${styles.card} ${styles.photoCard}`} data-o="2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={page.photoUrl} alt={page.displayName} width={800} height={1000} loading="lazy" decoding="async" />
                </figure>
              )}
              {socials.length > 0 && (
                <section className={`${styles.card} ${styles.smallCard}`} data-o="5" aria-label={t("contact.follow")}>
                  <h3 className={styles.cardLabel}>{t("contact.follow")}</h3>
                  <ul className={styles.socialList}>
                    {socials.map((k) => (
                      <li key={k}>
                        <a href={page.socials[k]} target="_blank" rel={EXTERNAL_REL}>
                          <SocialIcon kind={k} />
                          {t(`social.${k}`)}
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
