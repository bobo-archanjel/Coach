"use client";

import { useState, type ReactNode } from "react";
import { useN } from "../../i18n";
import { Icon } from "../Icon";
import { Sheet, ToastProvider } from "../Overlay";
import { Glass } from "../glass/Glass";
import { Avatar, Card, Ticks } from "../Surface";
import { Brand, NavList, TabBar, type NavDef } from "./Nav";
import { ThemeSwitch } from "./ThemeSwitch";
import s from "./shell.module.css";

export type TrainerNavKey = "prehlad" | "klienti" | "treningy" | "jedalnicky" | "kalendar" | "sablony" | "spravy" | "nastavenia";

const ITEMS: NavDef<TrainerNavKey>[] = [
  { key: "prehlad", icon: "home", label: "nav.prehlad" },
  { key: "klienti", icon: "users", label: "nav.klienti" },
  { key: "treningy", icon: "dumbbell", label: "nav.treningy" },
  { key: "jedalnicky", icon: "utensils", label: "nav.jedalnicky" },
  { key: "kalendar", icon: "calendar", label: "nav.kalendar" },
  { key: "sablony", icon: "template", label: "nav.sablony" },
  { key: "spravy", icon: "message", label: "nav.spravy" },
  { key: "nastavenia", icon: "settings", label: "nav.nastavenia" },
];

/** 4 záložky na mobile + „Viac“ so zvyškom */
const TAB_KEYS: TrainerNavKey[] = ["prehlad", "klienti", "treningy", "spravy"];
const MORE_KEYS: TrainerNavKey[] = ["jedalnicky", "kalendar", "sablony", "nastavenia"];

export const TRAINER_NAV_HREFS: Record<TrainerNavKey, string> = {
  prehlad: "/novy/trener/prehlad",
  klienti: "/novy/trener/klienti",
  treningy: "/novy/trener/treningy",
  jedalnicky: "/novy/trener/jedalnicky",
  kalendar: "/novy/trener/kalendar",
  sablony: "/novy/trener/sablony",
  spravy: "/novy/trener/spravy",
  nastavenia: "/novy/trener/nastavenia",
};

export type TrainerPlanUsage = { name: string; used: number; limit: number };

/**
 * Obal trénerskej časti. Desktop (od 880 px): sidebar 248 px (logo, navigácia s počtami, karta tarify
 * so značkami dole). Mobil: horná lišta + spodné záložky (4 + „Viac“ so sheetom).
 * Props: `active` = aktuálna položka, `userName`, `counts` = počty vpravo od názvu / odznaky záložiek
 * (napr. klienti, správy), `plan` = využitie tarify (`name`, `used`, `limit`), `hrefs` = prepísanie odkazov.
 * `narrow` = užší obsah; predvolene široký (1120 px).
 */
export function TrainerShell({
  active,
  userName,
  counts,
  plan,
  hrefs = TRAINER_NAV_HREFS,
  children,
}: {
  active: TrainerNavKey;
  userName: string;
  counts?: Partial<Record<TrainerNavKey, number>>;
  plan?: TrainerPlanUsage;
  hrefs?: Record<TrainerNavKey, string>;
  children: ReactNode;
}) {
  const t = useN();
  const [more, setMore] = useState(false);
  const tabItems = ITEMS.filter((i) => TAB_KEYS.includes(i.key));
  const moreItems = ITEMS.filter((i) => MORE_KEYS.includes(i.key));
  const moreActive = MORE_KEYS.includes(active);

  return (
    <ToastProvider lift>
      <div className={s.shell}>
        <aside className={s.side}>
          <Brand href={hrefs.prehlad} />
          <NavList items={ITEMS} active={active} hrefs={hrefs} counts={counts} label={t("shell.mainNav")} />
          {plan && (
            <Card pad={0} className={s.plan}>
              <b className={s.planName}>{plan.name}</b>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{t("shell.planUsage", { used: plan.used, limit: plan.limit })}</span>
              <div className={s.planTicks}>
                <Ticks total={plan.limit} done={plan.used} size="sm" label={t("shell.planUsage", { used: plan.used, limit: plan.limit })} />
              </div>
            </Card>
          )}
          <div className={s.sideFoot} style={plan ? undefined : { marginTop: "auto" }}>
            <ThemeSwitch />
            <div className={s.user}>
              <Avatar name={userName} size={32} />
              <span className={s.userName}>{userName}</span>
            </div>
          </div>
        </aside>

        <div className={s.main}>
          <Glass as="header" radius={26} refract className={s.topbar}>
            <Brand href={hrefs.prehlad} />
            <div className={s.topRight}>
              <Avatar name={userName} size={32} />
            </div>
          </Glass>
          <main>
            <div className={`${s.content} ${s.contentTrainer}`}>{children}</div>
          </main>
        </div>

        <TabBar
          items={tabItems}
          active={moreActive ? null : active}
          hrefs={hrefs}
          badges={counts}
          label={t("shell.mainNav")}
          extra={
            <button type="button" className={`${s.tab} ${moreActive ? s.tabOn : ""}`} onClick={() => setMore(true)} aria-haspopup="dialog">
              <Icon name="more" size={20} />
              {t("nav.viac")}
            </button>
          }
        />

        <Sheet open={more} onClose={() => setMore(false)} title={t("nav.viac")} closeLabel={t("common.close")}>
          <div className={s.moreList}>
            <NavList items={moreItems} active={active} hrefs={hrefs} counts={counts} label={t("shell.moreNav")} onNavigate={() => setMore(false)} />
            {plan && (
              <Card pad={16}>
                <b className={s.planName}>{plan.name}</b>
                <span style={{ fontSize: 13 }}>{t("shell.planUsage", { used: plan.used, limit: plan.limit })}</span>
                <div className={s.planTicks}>
                  <Ticks total={plan.limit} done={plan.used} size="sm" />
                </div>
              </Card>
            )}
            <ThemeSwitch />
          </div>
        </Sheet>
      </div>
    </ToastProvider>
  );
}

