"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useSearchParams } from "next/navigation";
import dash from "../dashboard/dashboard.module.css";

export interface SectionTabItem {
  id: string;
  label: string;
  content: ReactNode;
}

/**
 * Záložky sekcií stránky (detail klienta, nastavenia trénera). Prepínanie je čisto klientské
 * (žiadna re-fetch dát) — obsah sekcií je už vyrenderovaný na serveri a poslaný sem ako hotové
 * React nody. Úvodná sekcia z `?<param>=`; prepnutie ju zapíše do adresy bez navigácie
 * (prvá sekcia parameter odstráni), takže obnovenie stránky ostane na tej istej záložke.
 *
 * Rad tlačidiel hore (detail klienta aj nastavenia trénera, tvar `.clientTabs` z dashboard.module.css);
 * na mobile sa rad posúva do strán.
 */
export function SectionTabs({
  sections,
  initialId,
  param,
  ariaLabel,
  tourPrefix,
  tourId,
  wide,
  clearParams,
  aside,
  asideFor,
}: {
  sections: SectionTabItem[];
  initialId?: string;
  param: string;
  ariaLabel: string;
  tourPrefix?: string;
  tourId?: string;
  /** rad záložiek na celú šírku stĺpca (viac záložiek, než sa zmestí do 560px) */
  wide?: boolean;
  /** ďalšie parametre adresy, ktoré patria len k niektorej sekcii — pri prepnutí sa odstránia */
  clearParams?: string[];
  /** prvok vpravo vedľa radu záložiek (napr. tlačidlo akcie); bez neho sa rad vykreslí ako doteraz */
  aside?: ReactNode;
  /** zobraz `aside` len na tejto sekcii; na ostatných je skrytý, ale ostáva pripojený (stav, napr. posledné AI zhrnutie, sa nestratí) */
  asideFor?: string;
}) {
  const baseId = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [activeId, setActiveIdState] = useState(
    initialId && sections.some((s) => s.id === initialId)
      ? initialId
      : (sections[0]?.id ?? ""),
  );
  const active = sections.find((s) => s.id === activeId) ?? sections[0];

  // odkaz na inú sekciu tej istej stránky (napr. „Záujemcovia“ vo Verejnej stránke, zvonček): komponent ostáva
  // pripojený, takže initialId sa už nepoužije — sekcia sa prepne podľa adresy
  const query = useSearchParams().get(param);
  const seenQuery = useRef(query);
  useEffect(() => {
    if (seenQuery.current === query) return;
    seenQuery.current = query;
    // skutočná adresa (pri rýchlom prepínaní môže byť `query` o krok pozadu)
    const id =
      new URL(window.location.href).searchParams.get(param) ?? sections[0]?.id;
    if (id && sections.some((s) => s.id === id)) setActiveIdState(id);
  }, [query, param, sections]);

  // posuvný rad (mobil): aktívna záložka sa posunie do viditeľnej časti — aj pri otvorení cez ?<param>=
  // (posúva sa len rad záložiek, nie stránka)
  const firstScroll = useRef(true);
  useEffect(() => {
    const el = tabRefs.current[sections.findIndex((s) => s.id === activeId)];
    const list = el?.parentElement;
    if (!el || !list || list.scrollWidth <= list.clientWidth) return;
    const a = el.getBoundingClientRect();
    const l = list.getBoundingClientRect();
    const left = list.scrollLeft + (a.left - l.left) - (l.width - a.width) / 2;
    list.scrollTo({
      left: Math.max(0, left),
      behavior: firstScroll.current ? "auto" : "smooth",
    });
    firstScroll.current = false;
  }, [activeId, sections]);

  const setActiveId = (id: string) => {
    setActiveIdState(id);
    const url = new URL(window.location.href);
    for (const k of clearParams ?? []) url.searchParams.delete(k);
    if (id === sections[0]?.id) url.searchParams.delete(param);
    else url.searchParams.set(param, id);
    // null (nie history.state): Next tak zmenu adresy zaznamená a useSearchParams ostane presný — bez toho by neskorší
    // odkaz na sekciu z pôvodnej adresy nič neprepol
    window.history.replaceState(null, "", url);
  };

  // šípky, Home/End medzi záložkami (WAI-ARIA tabs)
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const i = sections.findIndex((s) => s.id === active?.id);
    const n = sections.length;
    const forward = e.key === "ArrowRight" || e.key === "ArrowDown";
    const back = e.key === "ArrowLeft" || e.key === "ArrowUp";
    const next = forward
      ? (i + 1) % n
      : back
        ? (i - 1 + n) % n
        : e.key === "Home"
          ? 0
          : e.key === "End"
            ? n - 1
            : -1;
    if (next < 0) return;
    e.preventDefault();
    setActiveId(sections[next].id);
    tabRefs.current[next]?.focus();
  }

  const tablist = (
    <div
      className={`${dash.clientTabs} ${wide ? dash.clientTabsWide : ""}`}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      data-no-swipe
      data-tour={tourId}
    >
      {sections.map((s, i) => {
        const selected = s.id === active?.id;
        return (
          <button
            key={s.id}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${baseId}-tab-${s.id}`}
            aria-selected={selected}
            aria-controls={`${baseId}-panel`}
            tabIndex={selected ? 0 : -1}
            className={`${dash.clientTab} ${selected ? dash.clientTabActive : ""}`}
            onClick={() => setActiveId(s.id)}
            data-tour={tourPrefix ? `${tourPrefix}${s.id}` : undefined}
          >
            {s.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className={dash.clientDetail}>
      {aside ? (
        <div className={dash.clientTabsBar}>
          {tablist}
          {asideFor ? <div style={{ display: active?.id === asideFor ? "contents" : "none" }}>{aside}</div> : aside}
        </div>
      ) : (
        tablist
      )}

      <div
        id={`${baseId}-panel`}
        role="tabpanel"
        aria-labelledby={active ? `${baseId}-tab-${active.id}` : undefined}
        className={dash.clientDetailContent}
      >
        {active?.content}
      </div>
    </div>
  );
}
