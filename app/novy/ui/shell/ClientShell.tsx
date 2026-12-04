"use client";

import type { ReactNode } from "react";
import { useN } from "../../i18n";
import { cx } from "../cx";
import { Avatar } from "../Surface";
import { ToastProvider } from "../Overlay";
import { Brand, NavList, TabBar, type NavDef } from "./Nav";
import { ThemeSwitch } from "./ThemeSwitch";
import s from "./shell.module.css";

export type ClientNavKey = "dnes" | "trening" | "strava" | "spravy" | "profil";

const ITEMS: NavDef<ClientNavKey>[] = [
  { key: "dnes", icon: "home", label: "nav.dnes" },
  { key: "trening", icon: "dumbbell", label: "nav.trening" },
  { key: "strava", icon: "utensils", label: "nav.strava" },
  { key: "spravy", icon: "message", label: "nav.spravy" },
  { key: "profil", icon: "user", label: "nav.profil" },
];

export const CLIENT_NAV_HREFS: Record<ClientNavKey, string> = {
  dnes: "/novy/klient/dnes",
  trening: "/novy/klient/trening",
  strava: "/novy/klient/strava",
  spravy: "/novy/klient/spravy",
  profil: "/novy/klient/profil",
};

/**
 * Obal klientskej časti. Mobil: spodná lišta 5 záložiek; od 880 px: ľavý sidebar 248 px.
 * Props: `active` = aktuálna záložka, `userName` = meno do sidebaru, `badges` = počty na záložkách
 * (napr. neprečítané správy), `hrefs` = prepísanie odkazov (predvolené CLIENT_NAV_HREFS),
 * `narrow` = užší obsah (760 px) na desktope. Obsah stránky dáva ako `children`.
 */
export function ClientShell({
  active,
  userName,
  badges,
  hrefs = CLIENT_NAV_HREFS,
  narrow = true,
  children,
}: {
  active: ClientNavKey;
  userName: string;
  badges?: Partial<Record<ClientNavKey, number>>;
  hrefs?: Record<ClientNavKey, string>;
  narrow?: boolean;
  children: ReactNode;
}) {
  const t = useN();
  return (
    <ToastProvider lift>
      <div className={s.shell}>
        <aside className={s.side}>
          <Brand href={hrefs.dnes} />
          <NavList items={ITEMS} active={active} hrefs={hrefs} counts={badges} label={t("shell.mainNav")} />
          <div className={s.sideFoot} style={{ marginTop: "auto" }}>
            <ThemeSwitch />
            <div className={s.user}>
              <Avatar name={userName} size={32} />
              <span className={s.userName}>{userName}</span>
            </div>
          </div>
        </aside>
        <main className={s.main}>
          <div className={cx(s.content, narrow && s.contentNarrow)}>{children}</div>
        </main>
        <TabBar refract items={ITEMS} active={active} hrefs={hrefs} badges={badges} label={t("shell.mainNav")} />
      </div>
    </ToastProvider>
  );
}
