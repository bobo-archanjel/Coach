import type { CSSProperties } from "react";
import { getTranslations } from "next-intl/server";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./fresh.module.css";
import { ArrowIcon, GlobeIcon, PinIcon } from "../shared";

/* Hrdina Fresh: veľké „Ahoj, som (okrúhla fotka) Meno.“ (fotka je vložená do riadka a škáluje sa s písmom, takže je aj na
   mobile), pod ním headline v sivej, čipy miesto / online, tlačidlá „Napíš mi“ a „Služby“ a riadok faktov len zo skutočných
   dát (počet služieb a špecializácií, online / osobne). Veľkosť písma sa obmedzuje podľa najdlhšieho slova mena (--wl). */
export async function FreshHero({ page, hasServices, hasAbout }: { page: PublicPageData; hasServices: boolean; hasAbout: boolean }) {
  const t = await getTranslations("publicPage");
  const words = page.displayName.split(/\s+/).filter(Boolean);
  const wl = Math.max(6, ...words.map((w) => Array.from(w).length));
  const secondary = hasServices ? { href: `#${SECTION_ANCHOR.services}`, label: t("fresh.services") } : hasAbout ? { href: `#${SECTION_ANCHOR.about}`, label: t("hero.secondaryAbout") } : null;
  const facts: { big: string; small: string }[] = [];
  if (page.services.length > 0) facts.push({ big: String(page.services.length), small: t("fresh.factServices", { count: page.services.length }) });
  if (page.specializations.length > 0) facts.push({ big: String(page.specializations.length), small: t("fresh.factSpecs", { count: page.specializations.length }) });
  if (page.online || page.location) {
    facts.push(page.online ? { big: t("fresh.modeOnline"), small: page.location ? t("fresh.modePlus") : t("fresh.modeTraining") } : { big: t("fresh.modeInPerson"), small: t("fresh.modeTraining") });
  }
  return (
    <section id="top" className={styles.hero} aria-labelledby="hero-title" data-kind="hero" data-variant="fresh" data-photo={page.photoUrl ? "yes" : "no"}>
      <div className={styles.wrap}>
        <h1 id="hero-title" className={styles.hello} style={{ "--wl": wl } as CSSProperties}>
          <span className={styles.hi}>{t("fresh.hello")}</span>{" "}
          {page.photoUrl && (
            <>
              <span className={styles.bubble} aria-hidden="true">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={page.photoUrl} alt="" width={160} height={160} fetchPriority="high" />
              </span>{" "}
            </>
          )}
          <span className={styles.who}>{page.displayName}.</span>
        </h1>
        {page.headline && <p className={styles.headline}>{page.headline}</p>}
        {(page.location || page.online) && (
          <ul className={styles.chips} aria-label={t("hero.locationLabel")}>
            {page.location && (
              <li>
                <PinIcon />
                {page.location}
              </li>
            )}
            {page.online && (
              <li>
                <GlobeIcon />
                {t("hero.online")}
              </li>
            )}
          </ul>
        )}
        <div className={styles.actions}>
          <a href={`#${SECTION_ANCHOR.contact}`} className={`${styles.btn} ${styles.btnPrimary}`}>
            {t("fresh.write")}
            <ArrowIcon />
          </a>
          {secondary && (
            <a href={secondary.href} className={`${styles.btn} ${styles.btnSoft}`}>
              {secondary.label}
            </a>
          )}
        </div>
        {facts.length > 0 && (
          <ul className={styles.facts} aria-label={t("fresh.facts")}>
            {facts.map((f) => (
              <li key={f.big + f.small}>
                <strong>{f.big}</strong>
                <span>{f.small}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
