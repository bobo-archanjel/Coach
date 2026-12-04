"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Checkbox } from "../../ui";
import { useHref } from "../_i18n-ostatne";
import o from "./o.module.css";

/** Podnavigácia (odkazy ako záložky): Jedálničky | Recepty, Moje recepty | Knižnica FitPilot… */
export function SubNav({ items, active, label }: { items: { key: string; href: string; label: string }[]; active: string; label: string }) {
  const href = useHref();
  return (
    <nav className={o.subnav} aria-label={label}>
      {items.map((it) => (
        <Link key={it.key} href={href(it.href)} className={o.subnavLink} aria-current={it.key === active ? "page" : undefined}>
          {it.label}
        </Link>
      ))}
    </nav>
  );
}

/** Odkaz s ohľadom na dev náhľad (`?preview=1`). */
export function PLink({ to, className, children, ...rest }: { to: string; className?: string; children: ReactNode } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  const href = useHref();
  return (
    <Link href={href(to)} className={className} {...rest}>
      {children}
    </Link>
  );
}

/** Zamknutá funkcia: krátka karta s odkazom na Predplatné. */
export function Locked({ title, text, cta }: { title: string; text?: string; cta: string }) {
  return (
    <div className={o.confirmRow} role="status" style={{ justifyContent: "space-between" }}>
      <span className={o.confirmText}>
        <b style={{ fontWeight: 600 }}>{title}</b>
        {text && <span style={{ display: "block", color: "var(--text-2)" }}>{text}</span>}
      </span>
      <PLink to="/novy/trener/predplatne" className={o.link}>
        {cta}
      </PLink>
    </div>
  );
}

/** Výber jedného alebo viacerých klientov (zaškrtávací zoznam); hodnoty sa posielajú ako skryté polia `name`. */
export function ClientPicker({ clients, selected, onChange, name, invalid }: { clients: { id: string; full_name: string }[]; selected: string[]; onChange: (ids: string[]) => void; name?: string; invalid?: boolean }) {
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <div
      role="group"
      style={{ display: "grid", gap: 2, maxHeight: 220, overflowY: "auto", padding: 8, border: `1px solid ${invalid ? "var(--error)" : "var(--field-line)"}`, borderRadius: 12, background: "var(--card)" }}
    >
      {clients.map((c) => (
        <Checkbox key={c.id} checked={selected.includes(c.id)} onChange={() => toggle(c.id)}>
          {c.full_name}
        </Checkbox>
      ))}
      {name && selected.map((id) => <input key={id} type="hidden" name={name} value={id} />)}
    </div>
  );
}
