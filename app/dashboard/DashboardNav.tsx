"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoMark } from "../components/LogoMark";
import { BrandLogo } from "../components/BrandLogo";
import brandStyles from "../components/branding.module.css";
import type { DashboardBrand } from "@/lib/branding/dashboard";
import { NavLinkPendingSignal } from "../components/NavigationProgress";
import { NavIcon, type NavIconName } from "../components/NavIcon";
import { useLiveUnread } from "../components/liveUnread";
import { NotificationBell } from "./NotificationBell";
import { revealInboxList } from "./spravy/ThreadSwipeBack";
import styles from "./dashboard.module.css";

// Poradie v menu (aj v spodnej lište na mobile): Správy hneď za Jedálničkami (feature/builder-cleanup).
const NAV_ITEMS: { href: string; label: "clients" | "plans" | "mealPlans" | "calendar" | "templates" | "messages"; icon: NavIconName; tour: string | null; match: (p: string) => boolean }[] = [
  { href: "/dashboard", label: "clients", icon: "users", tour: "nav-clients", match: (p: string) => p === "/dashboard" || p.startsWith("/dashboard/klienti") || p.startsWith("/dashboard/vyzvy") },
  { href: "/dashboard/treningy", label: "plans", icon: "dumbbell", tour: "nav-treningy", match: (p: string) => p.startsWith("/dashboard/treningy") },
  { href: "/dashboard/jedalnicky", label: "mealPlans", icon: "utensils", tour: "nav-vyziva", match: (p: string) => p.startsWith("/dashboard/jedalnicky") },
  { href: "/dashboard/spravy", label: "messages", icon: "message", tour: "nav-spravy", match: (p: string) => p.startsWith("/dashboard/spravy") },
  { href: "/dashboard/kalendar", label: "calendar", icon: "calendar", tour: "nav-kalendar", match: (p: string) => p.startsWith("/dashboard/kalendar") },
  { href: "/dashboard/sablony", label: "templates", icon: "template", tour: "nav-sablony", match: (p: string) => p.startsWith("/dashboard/sablony") },
  // Výzvy nie sú v menu — idú z Klientov („+ Nová výzva pre klientov“), preto tam svieti Klienti
];

/**
 * Navigácia trénera — rovnako ako klientsky portál: zvonček a avatar s iniciálou mena
 * (na mobile v hornej lište, na počítači avatar s menom dole v bočnom paneli). Avatar vedie
 * do Nastavení, kde je aj „Odhlásiť sa“ — Nastavenia preto nie sú medzi položkami menu.
 */
export function DashboardNav({
  unreadCount = 0,
  displayName = null,
  brand = null,
  poweredBy = null,
}: {
  unreadCount?: number;
  displayName?: string | null;
  /** značka trénera (Business) namiesto FitPilot; null = predvolený vzhľad */
  brand?: DashboardBrand | null;
  /** text „Beží na FitPilot“ (len keď je značka zapnutá) */
  poweredBy?: string | null;
}) {
  const pathname = usePathname();
  const t = useTranslations("nav");
  // Záujemcovia (zoznam aj detail) sú záložka Nastavení
  const settingsActive = pathname.startsWith("/dashboard/nastavenia") || pathname.startsWith("/dashboard/zaujemcovia");
  // počet zo servera (layout), kým zvonček nenačíta novší — potom naživo (nová správa, prečítané)
  const unread = useLiveUnread(unreadCount)?.total ?? unreadCount;

  return (
    <aside className={styles.sidebar}>
      <div className={styles.sidebarTop}>
        <Link href="/dashboard" className={styles.sidebarBrand}>
          {/* značka + text (wordmark je raster so svetlým textom — na svetlom skle by zmizol) */}
          {brand ? (
            <>
              {brand.logoUrl || brand.logoDarkUrl ? <BrandLogo src={brand.logoUrl} darkSrc={brand.logoDarkUrl} /> : <LogoMark className={styles.brandMark} />}
              <span className={`${styles.brandText} ${styles.brandTextBranded}`}>{brand.name || "FitPilot"}</span>
            </>
          ) : (
            <>
              <LogoMark className={styles.brandMark} />
              <span className={styles.brandText}>FitPilot</span>
            </>
          )}
        </Link>
        <NotificationBell initialUnread={unreadCount} />
      </div>

      <nav className={styles.navList} aria-label={t("trainerLabel")}>
        {NAV_ITEMS.map(({ href, label, icon, tour, match }) => {
          const active = match(pathname);
          const showBadge = href === "/dashboard/spravy" && unread > 0;
          return (
            <Link
              key={href}
              href={href}
              data-tour={tour ?? undefined}
              className={`${styles.navLink} ${active ? styles.navLinkActive : ""}`}
              aria-current={active ? "page" : undefined}
              // Správy s otvoreným vláknom → zoznam ukázať hneď, nie až po odpovedi servera
              // (inak na sekundu ostal viditeľný starý chat).
              onClick={href === "/dashboard/spravy" && pathname === href ? revealInboxList : undefined}
            >
              <NavIcon name={icon} className={styles.navIcon} />
              {t(label)}
              {showBadge && (
                <span className={styles.navBadge} aria-label={t("unreadBadge", { count: unread })}>
                  {unread}
                </span>
              )}
              <NavLinkPendingSignal id={href} highlight />
            </Link>
          );
        })}
      </nav>

      <Link
        href="/dashboard/nastavenia"
        className={`${styles.sidebarUser} ${settingsActive ? styles.sidebarUserOn : ""}`}
        data-tour="nav-nastavenia"
        aria-current={settingsActive ? "page" : undefined}
        aria-label={t("accountSettings", { name: displayName ?? t("account") })}
      >
        <span className={styles.userAvatar} aria-hidden="true">
          {displayName?.charAt(0).toUpperCase() || "?"}
        </span>
        <span className={styles.userName}>{displayName || t("settings")}</span>
        <NavLinkPendingSignal id="/dashboard/nastavenia" />
      </Link>
      {poweredBy && <p className={`${brandStyles.poweredBy} ${styles.sidebarPowered}`}>{poweredBy}</p>}
    </aside>
  );
}
