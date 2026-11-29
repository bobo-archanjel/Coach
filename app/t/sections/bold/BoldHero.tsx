import type { CSSProperties } from "react";
import { getTranslations } from "next-intl/server";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./bold.module.css";
import { ArrowIcon } from "../shared";

/* Hrdina Bold: mono riadok (miesto, online), obrovské meno cez celú šírku (veľkosť podľa najdlhšieho slova cez --len,
   škálovanie cez cqi), nadpis, tlačidlá „Napíš mi“ / „Služby“, riadok faktov len zo skutočných dát (počet služieb a
   špecializácií, online / osobne) a čiernobiela fotka s ostrými hranami. Bez fotky ostane len text. */
export async function BoldHero({ page, hasServices, hasAbout }: { page: PublicPageData; hasServices: boolean; hasAbout: boolean }) {
  const t = await getTranslations("publicPage");
  const words = page.displayName.split(/\s+/).filter(Boolean);
  const len = Math.max(5, ...words.map((w) => Array.from(w).length));
  const secondary = hasServices ? { href: `#${SECTION_ANCHOR.services}`, label: t("bold.services") } : hasAbout ? { href: `#${SECTION_ANCHOR.about}`, label: t("hero.secondaryAbout") } : null;
  const kicker = [page.location, page.online ? t("hero.online") : ""].filter(Boolean);
  const facts: { big: string; small: string }[] = [];
  if (page.services.length > 0) facts.push({ big: String(page.services.length), small: t("bold.factServices", { count: page.services.length }) });
  if (page.specializations.length > 0) facts.push({ big: String(page.specializations.length), small: t("bold.factSpecs", { count: page.specializations.length }) });
  if (page.online || page.location) {
    facts.push(page.online ? { big: t("bold.modeOnline"), small: page.location ? t("bold.modePlus") : t("bold.modeTraining") } : { big: t("bold.modeInPerson"), small: t("bold.modeTraining") });
  }
  return (
    <section id="top" className={styles.hero} aria-labelledby="hero-title" data-kind="hero" data-variant="bold" data-photo={page.photoUrl ? "yes" : "no"}>
      <div className={styles.wrap}>
        {kicker.length > 0 && (
          <ul className={styles.kicker}>
            {kicker.map((k) => (
              <li key={k}>{k}</li>
            ))}
          </ul>
        )}
        <h1 id="hero-title" className={styles.name} style={{ "--len": len } as CSSProperties}>
          {words.map((w, i) => (
            <span key={`${i}-${w}`} className={styles.nameWord}>
              {w}
              {i === words.length - 1 && (
                <span className={styles.nameDot} aria-hidden="true">
                  .
                </span>
              )}
            </span>
          ))}
        </h1>
        <div className={styles.heroGrid}>
          <div className={styles.heroInfo}>
            {page.headline && <p className={styles.headline}>{page.headline}</p>}
            <div className={styles.actions}>
              <a href={`#${SECTION_ANCHOR.contact}`} className={`${styles.btn} ${styles.btnPrimary}`}>
                {t("bold.write")}
                <ArrowIcon />
              </a>
              {secondary && (
                <a href={secondary.href} className={`${styles.btn} ${styles.btnGhost}`}>
                  {secondary.label}
                </a>
              )}
            </div>
            {facts.length > 0 && (
              <ul className={styles.facts} aria-label={t("bold.facts")}>
                {facts.map((f) => (
                  <li key={f.big + f.small}>
                    <strong>{f.big}</strong>
                    <span>{f.small}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {page.photoUrl && (
            <div className={styles.photo}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={page.photoUrl} alt={page.displayName} width={800} height={1000} fetchPriority="high" />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
