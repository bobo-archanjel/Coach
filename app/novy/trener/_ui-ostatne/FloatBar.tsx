"use client";

import type { ReactNode } from "react";
import { GlassBar } from "../../ui";
import o from "./o.module.css";

/** Plávajúca lišta (zhrnutie, uloženie) — Liquid Glass len na tejto „chrome“ vrstve, obsah pod ňou ostáva pevný. */
export function FloatBar({ children, actions, label }: { children?: ReactNode; actions?: ReactNode; label: string }) {
  return (
    <GlassBar label={label} actions={actions} className={o.floatBar}>
      {children}
    </GlassBar>
  );
}
