import type { CSSProperties } from "react";
import { getTranslations } from "next-intl/server";
import { SECTION_ANCHOR } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "./editorial.module.css";
import { ArrowIcon } from "../shared";

/* Hrdina Editorial: meno obrovskými tenkými verzálkami, každé slovo na vlastnom riadku, v prvom riadku je okrúhla
   (kapsulová) fotka vložená za slovo. Veľkosť písma sa počíta z najdlhšieho riadku (--len, v „znakoch“ vrátane fotky)
   a šírky kontajnera. Pod nadpisom odsek (headline), drobné kapitálky „miesto · online“ a tlačidlá „Napíš mi“ / „Služby“.
   Bez fotky ostane len text. */
export async function EditorialHero({ page, hasServices, hasAbout }: { page: PublicPageData; hasServices: boolean; hasAbout: boolean }) {
  const t = await getTranslations("publicPage");
  const words = page.displayName.split(/\s+/).filter(Boolean);
  const photo = page.photoUrl;
  const lens = words.map((w, i) => Array.from(w).length + (photo && i === 0 ? 2.2 : 0));
  const len = Math.max(6, ...lens);
  const secondary = hasServices ? { href: `#${SECTION_ANCHOR.services}`, label: t("editorial.services") } : hasAbout ? { href: `#${SECTION_ANCHOR.about}`, label: t("hero.secondaryAbout") } : null;
  const meta = [page.location, page.online ? t("hero.online") : ""].filter(Boolean);
  return (
    <section id="top" className={styles.hero} aria-labelledby="hero-title" data-kind="hero" data-variant="editorial" data-photo={photo ? "yes" : "no"}>
      <div className={styles.wrap}>
        <h1 id="hero-title" className={styles.name} style={{ "--len": len } as CSSProperties}>
          {words.map((w, i) => (
            <span key={`${i}-${w}`} className={styles.nameLine}>
              {w}
              {photo && i === 0 && (
                <span className={styles.capsule} aria-hidden="true">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo} alt="" width={800} height={1000} fetchPriority="high" />
                </span>
              )}
            </span>
          ))}
        </h1>
        <div className={styles.heroFoot}>
          {meta.length > 0 && <p className={styles.caps}>{meta.join(" · ")}</p>}
          {page.headline && <p className={styles.headline}>{page.headline}</p>}
          <div className={styles.actions}>
            <a href={`#${SECTION_ANCHOR.contact}`} className={`${styles.btn} ${styles.btnPrimary}`}>
              {t("editorial.write")}
              <ArrowIcon />
            </a>
            {secondary && (
              <a href={secondary.href} className={styles.textLink}>
                {secondary.label}
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
