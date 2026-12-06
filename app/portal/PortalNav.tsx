"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoMark } from "@/app/components/LogoMark";
import { NavLinkPendingSignal } from "@/app/components/NavigationProgress";
import { useLiveUnread } from "@/app/components/liveUnread";
import { NotificationBellSlot } from "./NotificationBell";
import { NavIcon, type NavIconName } from "@/app/components/NavIcon";
import s from "./portal.module.css";
import { BrandLogo } from "@/app/components/BrandLogo";

const BASE = "/portal";

/** `tour` = kotva kroku onboarding návodu (lib/onboarding/tourSteps.ts, data-tour). */
const NAV_ITEMS: { href: string; label: "today" | "training" | "nutrition" | "diary" | "chat" | "aiCoach"; icon: NavIconName; tour: string | null; match: (p: string) => boolean }[] = [
  { href: BASE, label: "today", icon: "home", tour: "nav-today", match: (p: string) => p === BASE },
  { href: `${BASE}/trening`, label: "training", icon: "dumbbell", tour: "nav-trening", match: (p: string) => p.startsWith(`${BASE}/trening`) },
  { href: `${BASE}/strava`, label: "nutrition", icon: "utensils", tour: "nav-strava", match: (p: string) => p.startsWith(`${BASE}/strava`) },
  { href: `${BASE}/dennik`, label: "diary", icon: "diary", tour: "nav-dennik", match: (p: string) => p.startsWith(`${BASE}/dennik`) },
  { href: `${BASE}/chat`, label: "chat", icon: "message", tour: "nav-chat", match: (p: string) => p.startsWith(`${BASE}/chat`) },
  // AI Kouč len pre klientov s prideleným trénerom — viď aiKoucVisible nižšie.
  { href: `${BASE}/ai-kouc`, label: "aiCoach", icon: "coach", tour: "nav-ai", match: (p: string) => p.startsWith(`${BASE}/ai-kouc`) },
];

/**
 * Navigácia portálu — položky, podmienky (AI Kouč, bodka neprečítanej správy)
 * a skrývanie pri otvorenej klávesnici. Mobil: plávajúca sklenená lišta dole. Počítač (od 880px): bočný panel ako trénerov dashboard v6 — logo,
 * položky pod sebou a klient dole (odkaz na Profil); hlavička sa skryje.
 */
export function PortalNav({
  chatUnread = false,
  aiKoucVisible = true,
  displayName = null,
  brandName = null,
  brandLogoUrl = null,
  brandLogoDarkUrl = null,
  avatarFrameClass = "",
}: {
  chatUnread?: boolean;
  aiKoucVisible?: boolean;
  displayName?: string | null;
  /** značka trénera (branding, Business) — null = FitPilot */
  brandName?: string | null;
  brandLogoUrl?: string | null;
  /** logo pre tmavú tému (ak ho tréner nahral) */
  brandLogoDarkUrl?: string | null;
  /** rámik avatara z odmien za úrovne (gamifikácia v2) — na počítači je avatar tu, hlavička je skrytá */
  avatarFrameClass?: string;
}) {
  const pathname = usePathname();
  const t = useTranslations("nav");
  const items = aiKoucVisible ? NAV_ITEMS : NAV_ITEMS.filter((item) => item.href !== `${BASE}/ai-kouc`);
  // stav zo servera (layout), kým zvonček nenačíta novší — potom naživo (nová správa, prečítané)
  const live = useLiveUnread(chatUnread);
  const hasUnread = live ? live.total > 0 : chatUnread;

  // Otvorená mobilná klávesnica — visualViewport je spoľahlivejší signál než CSS
  // jednotky (rovnaká logika ako PortalNav); lišta by inak visela nad klávesnicou.
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      setKeyboardOpen(window.innerHeight - vv.height > 150);
    };
    vv.addEventListener("resize", onResize);
    onResize();
    return () => vv.removeEventListener("resize", onResize);
  }, []);

  return (
    <aside className={s.v6Side}>
      <div className={s.v6SideTopRow}>
        <Link href={BASE} className={s.v6SideBrand}>
          {brandLogoUrl || brandLogoDarkUrl ? (
            <BrandLogo src={brandLogoUrl} darkSrc={brandLogoDarkUrl} />
          ) : (
            <LogoMark className={s.v6BrandMark} />
          )}
          <span className={s.v6BrandText}>{brandName || "FitPilot"}</span>
        </Link>
        <NotificationBellSlot placement="side" />
      </div>
      <nav
        className={`${s.v6Nav} ${keyboardOpen ? s.v6NavHidden : ""}`}
        aria-label={t("clientLabel")}
        aria-hidden={keyboardOpen || undefined}
      >
        {items.map(({ href, label, icon, tour, match }) => {
          const active = match(pathname);
          const showDot = href === `${BASE}/chat` && hasUnread && !active;
          return (
            <Link
              key={href}
              href={href}
              data-tour={tour ?? undefined}
              className={`${s.v6NavItem} ${active ? s.v6NavItemOn : ""}`}
              aria-current={active ? "page" : undefined}
            >
              <span className={s.v6NavIconWrap}>
                <NavIcon name={icon} className={s.v6NavIcon} />
                {showDot && <span className={s.v6NavDot} aria-hidden="true" />}
              </span>
              {t(label)}
              {showDot && <span className={s.srOnly}>{t("newMessage")}</span>}
              <NavLinkPendingSignal id={href} highlight />
            </Link>
          );
        })}
      </nav>
      <Link
        href={`${BASE}/profil`}
        className={`${s.v6SideUser} ${pathname.startsWith(`${BASE}/profil`) ? s.v6SideUserOn : ""}`}
        data-tour="nav-profil"
        aria-current={pathname.startsWith(`${BASE}/profil`) ? "page" : undefined}
      >
        <span className={`${s.v6SideAvatar} ${avatarFrameClass}`} aria-hidden="true">
          {displayName?.trim().charAt(0).toUpperCase() || "?"}
        </span>
        <span className={s.v6SideName}>{displayName?.trim() || t("profile")}</span>
        <NavLinkPendingSignal id={`${BASE}/profil`} />
      </Link>
    </aside>
  );
}
