"use client";

/* Šípka späť na podstránkach (vedľa nadpisu). Potiahnutie na mobile (SwipeBack) funguje popri nej
   a vedie na to isté miesto. */
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { AppLink } from "./AppLink";
import s from "./Back.module.css";

type BackProps = {
  /** kam šípka vedie; bez href = tlačidlo s onClick (zatvoriť builder v portáli) */
  href?: string;
  onClick?: () => void;
  /** názov pre čítačky, bežne „Späť“ */
  label?: string;
};

export function BackButton({ href, onClick, label }: BackProps) {
  const t = useTranslations("common");
  const name = label ?? t("back");
  const icon = (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </svg>
  );
  return href ? (
    <AppLink href={href} onClick={onClick} className={s.btn} aria-label={name} title={name}>
      {icon}
    </AppLink>
  ) : (
    <button type="button" onClick={onClick} className={s.btn} aria-label={name} title={name}>
      {icon}
    </button>
  );
}

/** Hlavička podstránky so šípkou vľavo. `field` = vedľa šípky je pole s popisom (názov v builderi). */
export function BackHead({ field = false, children, ...back }: BackProps & { field?: boolean; children: ReactNode }) {
  return (
    <div className={`${s.head} ${field ? s.field : ""}`}>
      <BackButton {...back} />
      <div className={s.body}>{children}</div>
    </div>
  );
}
