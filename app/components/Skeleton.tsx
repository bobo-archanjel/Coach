import type { CSSProperties, ReactNode } from "react";
import s from "./Skeleton.module.css";

/* Stavebné kocky skeletonov (app/dashboard/RouteSkeletons.tsx, app/portal/RouteSkeletons.tsx).
   Pulzuje len koreň (jedna animácia opacity na celý skeleton), nie každý blok zvlášť. */

type Size = number | string;

/** Koreň skeletonu. `gap` = odstup medzi blokmi skutočnej stránky. */
export function Skel({ gap = 0, className = "", children }: { gap?: Size; className?: string; children: ReactNode }) {
  return (
    <div className={`${s.root} ${className}`} style={{ gap }} aria-hidden="true" data-skeleton="">
      {children}
    </div>
  );
}

/** Plocha namiesto textu, tlačidla alebo obrázka. */
export function Bar({ w = "100%", h = 12, r = 999, style }: { w?: Size; h?: Size; r?: number; style?: CSSProperties }) {
  return <div className={s.bar} style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

/** Karta s rovnakým pozadím a okrajom ako skutočné karty. */
export function Box({ gap = 12, r = 26, pad, style, children }: { gap?: number; r?: number; pad?: Size; style?: CSSProperties; children?: ReactNode }) {
  return (
    <div className={s.box} style={{ gap, borderRadius: r, padding: pad, ...style }}>
      {children}
    </div>
  );
}

export function Row({ gap = 12, style, children }: { gap?: number; style?: CSSProperties; children: ReactNode }) {
  return (
    <div className={s.row} style={{ gap, ...style }}>
      {children}
    </div>
  );
}

/** Dva riadky textu pod sebou (názov + popis), vyplní zvyšok riadku. */
export function Lines({ w = "55%", w2 = "35%" }: { w?: Size; w2?: Size }) {
  return (
    <div className={s.lines}>
      <Bar w={w} h={14} />
      <Bar w={w2} h={11} />
    </div>
  );
}

/** Nadpis stránky s podnadpisom. `back` = podstránka so šípkou späť (BackHead). */
export function Title({ w = 180, sub = true, mb = 0, back = false }: { w?: Size; sub?: boolean; mb?: number; back?: boolean }) {
  return (
    <div className={s.titleRow} style={{ marginBottom: mb }}>
      {back && <Bar w={40} h={40} style={{ flex: "none" }} />}
      <div className={s.title}>
        <Bar w={w} h={34} r={12} />
        {sub && <Bar w="min(300px, 80%)" h={14} />}
      </div>
    </div>
  );
}

export const times = (n: number, render: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => render(i));
