"use client";

import Image from "next/image";
import Link, { useLinkStatus } from "next/link";
import { useN, type NovyKey } from "../../i18n";
import { cx } from "../cx";
import { Icon, type IconName } from "../Icon";
import { Glass } from "../glass/Glass";
import s from "./shell.module.css";

export type NavDef<K extends string> = { key: K; icon: IconName; label: NovyKey };

export function Brand({ href }: { href: string }) {
  return (
    <Link href={href} className={s.brand}>
      <Image src="/brand/logo-mark.png" alt="" width={26} height={26} priority />
      FitPilot
    </Link>
  );
}

/** Okamžitá odozva na ťuknutie: kým sa cieľ načítava, položka dostane „stlačený“ podklad. */
function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <span className={s.pending} aria-hidden="true" /> : null;
}

/** Zoznam odkazov (sidebar, sheet „Viac“). `counts` = číslo vpravo od názvu. */
export function NavList<K extends string>({
  items,
  active,
  hrefs,
  counts,
  label,
  onNavigate,
}: {
  items: NavDef<K>[];
  active: K;
  hrefs: Record<K, string>;
  counts?: Partial<Record<K, number>>;
  label: string;
  onNavigate?: () => void;
}) {
  const t = useN();
  return (
    <nav className={s.nav} aria-label={label}>
      {items.map((it) => {
        const n = counts?.[it.key];
        return (
          <Link key={it.key} href={hrefs[it.key]} className={cx(s.navItem, it.key === active && s.navOn)} aria-current={it.key === active ? "page" : undefined} onClick={onNavigate}>
            <Pending />
            <Icon name={it.icon} />
            {t(it.label)}
            {n ? <span className={s.count}>{n}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** Spodná lišta (mobil) — presne 5 položiek; posledná môže byť tlačidlo („Viac“). */
export function TabBar<K extends string>({
  items,
  active,
  hrefs,
  badges,
  label,
  extra,
  inline,
  refract,
}: {
  items: NavDef<K>[];
  active: K | null;
  hrefs: Record<K, string>;
  badges?: Partial<Record<K, number>>;
  label: string;
  extra?: React.ReactNode;
  /** len pre štýlový sprievodca: nie je pripnutá k spodnému okraju */
  inline?: boolean;
  /** lom svetla na okraji (drahý efekt — len klientská spodná lišta) */
  refract?: boolean;
}) {
  const t = useN();
  return (
    <Glass as="nav" radius={30} refract={refract} className={cx(s.tabbar, inline && s.tabbarInline)} aria-label={label}>
      {items.map((it) => {
        const n = badges?.[it.key];
        return (
          <Link key={it.key} href={hrefs[it.key]} className={cx(s.tab, it.key === active && s.tabOn)} aria-current={it.key === active ? "page" : undefined}>
            <Pending />
            <Icon name={it.icon} size={20} />
            {t(it.label)}
            {n ? <span className={s.tabBadge}>{n > 99 ? "99+" : n}</span> : null}
          </Link>
        );
      })}
      {extra}
    </Glass>
  );
}
