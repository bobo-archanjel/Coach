"use client";

import Link from "next/link";
import { Badge, Card, EmptyState, Icon, PageHeader } from "../../../ui";
import { Bar, SectionHead } from "../../_ui/kui";
import { useK } from "../../i18n";
import s from "../profil.module.css";
import k from "../../_ui/kui.module.css";

export type UspechyVM = {
  levelLine: string;
  xpLine: string;
  percent: number;
  toNext: string;
  badges: { id: string; name: string; desc: string; earned: boolean; meta: string; progress: { value: number; goal: number; text: string } | null }[];
  records: { name: string; best: string; last: string }[];
};

export function UspechyView({ vm }: { vm: UspechyVM | null }) {
  const t = useK();
  if (!vm) return <EmptyState icon="info" title={t("ach.unavailable")} />;
  const earned = vm.badges.filter((b) => b.earned).length;
  return (
    <div className={k.stackLg}>
      <PageHeader
        title={t("ach.title")}
        meta={
          <Link href="/novy/klient/profil" style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "inherit", textDecoration: "none" }}>
            <Icon name="chevronLeft" size={16} />
            {t("nav.profile")}
          </Link>
        }
      />
      <Card pad={20}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontWeight: 500, marginBottom: 8 }}>
          <span>{vm.levelLine}</span>
          <span className={k.muted}>{vm.xpLine}</span>
        </div>
        <Bar value={vm.percent} max={100} label={vm.levelLine} />
        <p className={k.muted} style={{ marginTop: 8 }}>{vm.toNext}</p>
      </Card>
      <section>
        <SectionHead title={t("ach.badges")} sub={t("ach.count", { earned, total: vm.badges.length })} />
        <ul className={s.badges}>
          {vm.badges.map((b) => (
            <li key={b.id} className={`${s.badge} ${b.earned ? "" : s.badgeLocked}`}>
              <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span className={s.badgeName}>{b.name}</span>
                {b.earned && <Badge tone="moss">{t("ach.earned")}</Badge>}
              </span>
              <span className={s.badgeDesc}>{b.desc}</span>
              {b.progress && (
                <>
                  <Bar value={b.progress.value} max={b.progress.goal} label={b.name} />
                  <span className={k.muted}>{b.progress.text}</span>
                </>
              )}
              {b.meta && <span className={k.muted}>{b.meta}</span>}
            </li>
          ))}
        </ul>
      </section>
      <Card pad={20}>
        <SectionHead title={t("ach.records")} />
        {vm.records.length === 0 ? (
          <p className={k.muted}>{t("ach.recordsEmpty")}</p>
        ) : (
          <dl className={s.rows}>
            {vm.records.map((r) => (
              <div key={r.name} className={s.rowItem}>
                <dt style={{ color: "var(--text)" }}>{r.name}</dt>
                <dd>
                  {r.best} <span className={k.muted}>· {r.last}</span>
                </dd>
              </div>
            ))}
          </dl>
        )}
      </Card>
    </div>
  );
}
