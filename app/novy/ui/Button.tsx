"use client";

import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";
import s from "./ui.module.css";

type Common = {
  variant?: "primary" | "secondary" | "ghost";
  size?: "md" | "sm";
  /** na celú šírku rodiča */
  block?: boolean;
  /** len ikona (štvorec) — vždy dodaj aria-label */
  iconOnly?: boolean;
  busy?: boolean;
  children?: ReactNode;
};

export type ButtonProps = Common & ButtonHTMLAttributes<HTMLButtonElement>;

export function Button({ variant = "primary", size = "md", block, iconOnly, busy, className, children, disabled, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(s.btn, s[variant], size === "sm" && s.sm, block && s.block, iconOnly && s.iconOnly, className)}
    >
      {busy && <span className={s.spinner} aria-hidden="true" />}
      {children}
    </button>
  );
}

/** Odkaz vzhľadom ako tlačidlo (next/link). */
export function ButtonLink({
  variant = "primary",
  size = "md",
  block,
  iconOnly,
  className,
  href,
  children,
  ...rest
}: Omit<Common, "busy"> & { href: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  return (
    <Link {...rest} href={href} className={cx(s.btn, s[variant], size === "sm" && s.sm, block && s.block, iconOnly && s.iconOnly, className)}>
      {children}
    </Link>
  );
}

/** Textové tlačidlo v farbe akcentu („Poslať znova“, „Vytvoriť účet“). */
export function LinkButton({ className, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...rest} type={type} className={cx(s.link, className)} />;
}
