"use client";

// Obrazovka jedného kroku prihlásenia/onboardingu: hore späť (ghost ikona 40 px) + značky postupu
// + „Preskočiť“, nadpis 28/600, obsah, hlavná akcia dole (na mobile prilepená, na desktope
// v normálnom toku v strede 440 px stĺpca).

import type { ReactNode } from "react";
import { useN } from "../i18n";
import { Button, Icon, LinkButton, Ticks, cx } from "../ui";
import f from "./flow.module.css";

export function Screen({
  title,
  sub,
  onBack,
  progress,
  onSkip,
  actions,
  children,
}: {
  title: string;
  sub?: ReactNode;
  onBack?: () => void;
  /** postup: index aktuálneho kroku (od 0) a počet krokov */
  progress?: { index: number; total: number };
  onSkip?: () => void;
  actions: ReactNode;
  children?: ReactNode;
}) {
  const t = useN();
  return (
    <div className={f.page}>
      <div className={cx(f.screen)}>
        <header className={f.header}>
          {onBack ? (
            <Button variant="ghost" size="sm" iconOnly onClick={onBack} aria-label={t("common.back")}>
              <Icon name="chevronLeft" size={20} />
            </Button>
          ) : (
            <span className={f.backSpacer} aria-hidden="true" />
          )}
          {progress ? (
            <div className={f.progress}>
              <Ticks fill total={progress.total} done={progress.index + 1} label={t("common.progress", { n: progress.index + 1, total: progress.total })} />
            </div>
          ) : (
            <span className={f.headerFill} />
          )}
          {onSkip ? (
            <LinkButton className={f.skip} onClick={onSkip}>
              {t("common.skip")}
            </LinkButton>
          ) : (
            <span className={f.backSpacer} aria-hidden="true" />
          )}
        </header>
        <div className={f.body}>
          <h1 className={f.title} tabIndex={-1} data-step-title="">
            {title}
          </h1>
          {sub && <p className={f.sub}>{sub}</p>}
          {children}
        </div>
        <div className={f.actions}>{actions}</div>
      </div>
    </div>
  );
}

