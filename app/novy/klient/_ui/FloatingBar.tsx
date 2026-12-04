import type { ReactNode } from "react";
import { GlassBar } from "../../ui";
import s from "./kui.module.css";

/* Plávajúca lišta nad spodnou navigáciou (časovač + hlavná akcia tréningu). Sklo len na lište,
   obsah pod ňou ostáva pevný. Odsadenie nad záložkovou lištou rieši `.floatBar` (--glass-offset). */
export function FloatingBar({ children, label }: { children: ReactNode; label: string }) {
  return (
    <GlassBar label={label} className={s.floatBar}>
      {children}
    </GlassBar>
  );
}
