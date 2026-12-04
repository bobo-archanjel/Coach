"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Avatar, Badge, Card, EmptyState, Icon, StickyGlass, Tabs, Ticks } from "../../ui";
import { useTT, useTrainerLocale } from "../_i18n";
import { agoLabel, plural } from "../_ui/format";
import type { RosterClient } from "../_data/roster";
import s from "./klienti.module.css";

type Filter = "all" | "active" | "late" | "ended";

export function KlientiView({ roster }: { roster: RosterClient[] }) {
  const t = useTT();
  const intl = useTrainerLocale();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const date = (iso: string) => new Date(iso).toLocaleDateString(intl, { day: "numeric", month: "numeric", year: "numeric" });

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return roster.filter((c) => {
      if (needle && !`${c.fullName} ${c.goal ?? ""}`.toLowerCase().includes(needle)) return false;
      if (filter === "active") return c.state === "active";
      if (filter === "late") return c.late;
      if (filter === "ended") return c.state !== "active";
      return true;
    });
  }, [roster, q, filter]);

  if (roster.length === 0) return <EmptyState icon="users" title={t("klienti.emptyTitle")} text={t("klienti.emptyText")} />;

  return (
    <>
      <StickyGlass className={s.tools}>
        <label className={s.search}>
          <Icon name="search" size={18} />
          <input type="search" value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder={t("klienti.search")} aria-label={t("klienti.search")} />
        </label>
        <Tabs
          variant="segmented"
          label={t("klienti.filter.label")}
          value={filter}
          onChange={setFilter}
          items={[
            { value: "all", label: t("klienti.filter.all") },
            { value: "active", label: t("klienti.filter.active") },
            { value: "late", label: t("klienti.filter.late") },
            { value: "ended", label: t("klienti.filter.ended") },
          ]}
        />
      </StickyGlass>

      {shown.length === 0 ? (
        <p className={s.none}>{t("klienti.noMatch")}</p>
      ) : (
        <Card pad={0} className={s.list}>
          {shown.map((c) => (
            <Link key={c.id} href={`/novy/trener/klienti/${c.id}`} className={`${s.row} ${c.state !== "active" ? s.rowMuted : ""}`}>
              <Avatar name={c.fullName} size={40} />
              <span className={s.who}>
                <span className={s.name}>{c.fullName}</span>
                <span className={s.sub}>
                  {[c.goal, c.activePlan ? t("klienti.plan", { name: c.activePlan.name }) : null, t("klienti.since", { date: date(c.since) })].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className={s.progress}>{c.state === "active" && c.activePlan && c.activePlan.total > 0 && <Ticks total={c.activePlan.total} done={c.activePlan.done} size="sm" />}</span>
              <span className={s.status}>
                {c.state === "deleting" ? (
                  <Badge>{t("klienti.status.deleting", { date: c.purgeAt ? date(c.purgeAt) : "" })}</Badge>
                ) : c.state === "ended" ? (
                  <Badge>{t("klienti.status.ended")}</Badge>
                ) : c.late ? (
                  <Badge tone="amber">{plural(t, "klienti.status.late", c.daysSince ?? 0, { days: c.daysSince ?? 0 })}</Badge>
                ) : c.activePlan ? (
                  <span className={s.last}>{t("klienti.lastWorkout", { when: agoLabel(t, c.lastWorkoutDays).toLowerCase() })}</span>
                ) : (
                  <Badge>{t("klienti.status.noPlan")}</Badge>
                )}
                {c.unread > 0 && (
                  <span className={s.pill} title={t("klienti.unread", { count: c.unread })} aria-label={t("klienti.unread", { count: c.unread })}>
                    {c.unread}
                  </span>
                )}
              </span>
            </Link>
          ))}
        </Card>
      )}
    </>
  );
}
