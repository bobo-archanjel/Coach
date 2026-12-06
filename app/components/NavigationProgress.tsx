"use client";

// Spätná väzba pri navigácii. Skeleton cieľa bežne ukáže `loading.tsx` (Next ho má
// v produkcii prednačítaný, takže hneď po kliku). Tu sú dve poistky okolo neho:
//  - položka menu sa zvýrazní okamžite (NavLinkPendingSignal highlight),
//  - keď sa do SKELETON_DELAY_MS nič nezmení (neprednačítaný odkaz, zmena ?parametra),
//    NavStage nahradí starý obsah skeletonom cieľa. Rýchla navigácia tak nebliká.

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLinkStatus } from "next/link";
import styles from "./NavigationProgress.module.css";

const NavPendingContext = createContext<{
  setPending: (id: string, value: boolean) => void;
  pending: boolean;
  /** href odkazu, na ktorý sa práve naviguje — nech overlay vie zvoliť skeleton
   * TVAROM zodpovedajúci cieľovej stránke (feature/navod), nie univerzálny. */
  pendingHref: string | null;
} | null>(null);

export function NavigationProgressProvider({ children }: { children: ReactNode }) {
  // Množina id-čiek aktuálne "pending" liniek — Set namiesto jedného booleanu,
  // nech dvojklik alebo prekrývajúce sa navigácie nezostanú v zlom stave.
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());
  // href, ktorý ZAČAL aktuálnu navigáciu — zamknutý, kým sa `pendingIds`
  // celkom nevyprázdni. Predtým sa prepisoval na KAŽDÉ hlásenie pending=true,
  // takže keď cieľová stránka počas prebiehajúcej navigácie stihla vykresliť
  // (a mount-nuť) VLASTNÉ odkazy skôr, než sa pôvodná navigácia dokončila, ich
  // signál (aj keď hneď zase pending=false) prepísal `activeHref` na ICH href
  // — overlay potom na poslednú sekundu preskočil na ZLÝ skeleton tesne pred
  // dokončením. Zamknutie na PRVÝ odkaz, ktorý naštartoval prázdnu množinu,
  // to rieši bez ohľadu na to, koľko ďalších signálov medzitým prebehne.
  const [activeHref, setActiveHref] = useState<string | null>(null);

  function setPending(id: string, value: boolean) {
    setPendingIds((prev) => {
      const isPending = prev.has(id);
      if (isPending === value) return prev;
      const next = new Set(prev);
      if (value) next.add(id);
      else next.delete(id);
      if (value && prev.size === 0) setActiveHref(id);
      else if (next.size === 0) setActiveHref(null);
      return next;
    });
  }

  return (
    <NavPendingContext.Provider value={{ setPending, pending: pendingIds.size > 0, pendingHref: activeHref }}>
      {children}
    </NavPendingContext.Provider>
  );
}

/** Vlož ako dieťa `<Link>` (nie mimo neho — useLinkStatus číta kontext z Linku).
 *  `highlight` = podklad položky počas načítavania (Link musí mať position: relative a isolation). */
export function NavLinkPendingSignal({ id, highlight = false }: { id: string; highlight?: boolean }) {
  const { pending } = useLinkStatus();
  const ctx = useContext(NavPendingContext);

  useEffect(() => {
    ctx?.setPending(id, pending);
    // Odhlásiť pri unmounte (napr. položka zmizne z navu) — nech "visí" navždy.
    return () => ctx?.setPending(id, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, id]);

  return highlight && pending ? <span className={styles.pending} aria-hidden="true" /> : null;
}

const SKELETON_DELAY_MS = 120;

/**
 * Obal obsahu stránky. Počas pomalej navigácie skryje starý obsah a na jeho mieste ukáže
 * skeleton cieľa — vždy vo viditeľnej časti okna, aj keď je stránka odskrolovaná.
 * `resolveSkeleton` vráti null, keď sa má nechať starý obsah (prepnutie vlákna v Správach).
 * `skeletonClassName` = trieda obalu obsahu, ak ho `children` nesú v sebe (portál: .v6Main).
 */
export function NavStage({
  resolveSkeleton,
  skeletonClassName = "",
  children,
}: {
  resolveSkeleton: (href: string) => ReactNode;
  skeletonClassName?: string;
  children: ReactNode;
}) {
  const href = useContext(NavPendingContext)?.pendingHref ?? null;
  const [shownHref, setShownHref] = useState<string | null>(null);
  const [top, setTop] = useState(0);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!href) return;
    const timer = setTimeout(() => setShownHref(href), SKELETON_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setShownHref(null);
    };
  }, [href]);

  const skeleton = href && shownHref === href ? resolveSkeleton(href) : null;
  const visible = Boolean(skeleton);

  useLayoutEffect(() => {
    if (!visible || !stage.current) return;
    // odskrolovaná stránka: skeleton začne hore vo viditeľnej ploche (na mobile pod hlavičkou 60 px);
    // odstup pod ňou nesie skeletonClassName, inak ho pridáme tu
    const mobile = window.innerWidth <= 880;
    const viewTop = (mobile ? 60 : 0) + (skeletonClassName ? 0 : mobile ? 28 : 40);
    setTop(Math.max(0, viewTop - stage.current.getBoundingClientRect().top));
  }, [visible, skeletonClassName]);

  return (
    <div ref={stage} className={styles.stage} data-loading={visible ? "" : undefined}>
      {children}
      {skeleton && (
        <div className={styles.skeleton} style={{ top }}>
          <div className={skeletonClassName}>{skeleton}</div>
        </div>
      )}
    </div>
  );
}
