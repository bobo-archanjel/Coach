import { getTranslations } from "next-intl/server";
import { EXTERNAL_REL, SOCIAL_KINDS } from "@/lib/publicPage/socials";
import { SECTION_ANCHOR, type SectionSpec } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import styles from "../site.module.css";
import { ArrowIcon, DumbbellIcon, GlobeIcon, PinIcon, SocialIcon } from "./shared";

/* Hrdina webu: meno (h1), nadpis, miesto / online, hlavné tlačidlo na #kontakt a druhý odkaz na služby (alebo „O mne“).
   Jedno značkovanie pre všetky šablóny — vzhľad podľa variantu rieši CSS: split (klasik, text vľavo + fotka vpravo),
   cover (šport, fotka na celú šírku s tmavým prelivom), editorial (minimal, veľký serif + vysoká fotka),
   arch (wellness, oblúková fotka). Bez fotky sa hrdina zjednoduší na text na farebnom podklade.
   `socials` (recept šablóny, socials = "hero"): ikonky sietí hneď pod hlavným tlačidlom. Variant split s fotkou má pri
   fotke sklenené štítky LEN zo skutočných dát (špecializácia, online, miesto) — vtedy sa miesto/online pod nadpisom
   neopakuje. Žiadne vymyslené čísla, hodnotenia ani počty klientov. */
export async function Hero({ page, spec, hasServices, hasAbout, socials }: { page: PublicPageData; spec: SectionSpec; hasServices: boolean; hasAbout: boolean; socials: boolean }) {
  const t = await getTranslations("publicPage");
  // „štatistické“ štítky (šport): prvé špecializácie vedľa miesta a online
  const tags = spec.variant === "cover" ? page.specializations.slice(0, 3) : [];
  const secondary = hasServices
    ? { href: `#${SECTION_ANCHOR.services}`, label: t("hero.secondaryServices") }
    : hasAbout
      ? { href: `#${SECTION_ANCHOR.about}`, label: t("hero.secondaryAbout") }
      : null;
  // štítky pri fotke (split): poradie = poloha v CSS (data-chip)
  const chips =
    spec.variant === "split" && page.photoUrl
      ? [
          ...(page.specializations[0] ? [{ kind: "spec", icon: <DumbbellIcon />, label: null, text: page.specializations[0] }] : []),
          ...(page.online ? [{ kind: "online", icon: <GlobeIcon />, label: null, text: t("hero.online") }] : []),
          ...(page.location ? [{ kind: "location", icon: <PinIcon />, label: t("hero.locationLabel"), text: page.location }] : []),
        ]
      : [];
  const showMeta = chips.length === 0 && (!!page.location || page.online || tags.length > 0);
  const socialKinds = socials ? SOCIAL_KINDS.filter((k) => page.socials[k]) : [];
  // dlhé meno (dlhé slovo) → menšie písmo nadpisu tam, kde ho šablóna zväčšuje
  const longestWord = Math.max(0, ...page.displayName.split(/\s+/).map((w) => Array.from(w).length));
  const fit = longestWord > 11 || Array.from(page.displayName).length > 26 ? "long" : undefined;

  const cover = spec.variant === "cover";
  const media = (
    <div className={styles.heroMedia}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={page.photoUrl ?? ""} alt={page.displayName} width={800} height={1000} fetchPriority="high" />
      {chips.length > 0 && (
        <ul className={styles.heroChips}>
          {chips.map((c) => (
            <li key={c.kind} className={styles.heroChip} data-chip={c.kind}>
              <span className={styles.heroChipIcon}>{c.icon}</span>
              <span className={styles.heroChipText}>
                {c.label && <span className={styles.srOnly}>{c.label}: </span>}
                {c.text}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <section id="top" className={styles.hero} aria-labelledby="hero-title" data-kind="hero" data-variant={spec.variant} data-band="base" data-photo={page.photoUrl ? "yes" : "no"}>
      {page.photoUrl && cover && media}
      <div className={`${styles.container} ${styles.heroInner}`}>
        <div className={styles.heroText}>
          <h1 id="hero-title" className={styles.h1} data-fit={fit}>
            {page.displayName}
          </h1>
          {page.headline && <p className={styles.headline}>{page.headline}</p>}
          {showMeta && (
            <ul className={styles.meta}>
              {page.location && (
                <li>
                  <PinIcon />
                  <span className={styles.srOnly}>{t("hero.locationLabel")}: </span>
                  {page.location}
                </li>
              )}
              {page.online && (
                <li>
                  <GlobeIcon />
                  {t("hero.online")}
                </li>
              )}
              {tags.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          )}
          <div className={styles.actions}>
            <a href={`#${SECTION_ANCHOR.contact}`} className={`${styles.btn} ${styles.btnPrimary}`}>
              {t("hero.cta")}
              <ArrowIcon />
            </a>
            {secondary && (
              <a href={secondary.href} className={`${styles.btn} ${styles.btnGhost}`}>
                {secondary.label}
              </a>
            )}
          </div>
          {socialKinds.length > 0 && (
            <div className={styles.heroSocial}>
              <p id="hero-social" className={styles.heroSocialLabel}>
                {t("contact.follow")}
              </p>
              <ul className={styles.socialIcons} aria-labelledby="hero-social">
                {socialKinds.map((k) => (
                  <li key={k}>
                    <a href={page.socials[k]} target="_blank" rel={EXTERNAL_REL} className={styles.socialIcon} aria-label={t(`social.${k}`)} title={t(`social.${k}`)}>
                      <SocialIcon kind={k} />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        {page.photoUrl && !cover && media}
      </div>
    </section>
  );
}
