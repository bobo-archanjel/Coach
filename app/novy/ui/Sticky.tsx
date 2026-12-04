"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { cx } from "./cx";
import s from "./ui.module.css";

/**
 * Zistí, či sa `position: sticky` prvok práve „drží“ na hornom okraji (bez posluchača scrollu — len
 * IntersectionObserver). Prvok má mať `top: calc(var(--stick) - 1px)`, takže keď sa prilepí, 1 px mu
 * ostane mimo koreňa a pomer viditeľnosti klesne pod 1. Zmeria aj prirodzenú výšku (`--ph-h`) a
 * výšku prilepeného stavu (`--st-h`), aby sa obsah pod ním pri prilepení neposunul.
 */
export function useStuck<T extends HTMLElement>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const top = Math.round(parseFloat(getComputedStyle(el).top) || 0) + 1;
    const io = new IntersectionObserver(([e]) => setStuck(e.intersectionRatio < 1 && e.boundingClientRect.top <= top), { threshold: [1], rootMargin: `-${top}px 0px 0px 0px` });
    io.observe(el);
    const ro = new ResizeObserver(() => {
      if (el.dataset.stuck === "true") el.style.setProperty("--st-h", `${el.offsetHeight}px`);
      else {
        el.style.setProperty("--ph-h", `${el.offsetHeight}px`);
        el.style.setProperty("--ph-mb", getComputedStyle(el).marginBottom);
      }
    });
    ro.observe(el);
    return () => {
      io.disconnect();
      ro.disconnect();
    };
  }, []);
  return [ref, stuck];
}

/**
 * Pás ovládačov stránky (záložky, filtre) — pri posune sa prilepí pod hlavičku a zmení sa na plávajúce
 * sklo, obsah ide pod ním. Pevný v normálnom toku, takže na začiatku stránky nie je vidieť žiadna zmena.
 */
export function StickyGlass({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  const [ref, stuck] = useStuck<HTMLDivElement>();
  return (
    <div ref={ref} className={cx(s.stickyGlass, className)} data-stuck={stuck ? "true" : "false"} style={style}>
      {children}
    </div>
  );
}
