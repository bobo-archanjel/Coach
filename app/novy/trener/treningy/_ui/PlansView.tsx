"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge, Button, Card, Dialog, EmptyState, Icon, BlockFallback, PageHeader, StickyGlass, Tabs, Ticks } from "../../../ui";
import { useTr, useTrN, useTrLocale } from "../_i18n";
import dynamic from "next/dynamic";

import { CreatePlanForm } from "./CreatePlanForm";
import { XIcon } from "./icons";
import type { ClientOption, PlanListItem, PlanStatus } from "./types";
import s from "./plans.module.css";

const AiPlanForm = dynamic(() => import("./AiPlanForm").then((m) => m.AiPlanForm), { loading: () => <BlockFallback height={320} /> });

type Filter = "all" | PlanStatus;
const norm = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function PlansView({ plans, clients, preview }: { plans: PlanListItem[]; clients: ClientOption[]; preview: boolean }) {
  const t = useTr();
  const tn = useTrN();
  const locale = useTrLocale();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [dlg, setDlg] = useState<null | "create" | "ai">(null);

  const count = (f: Filter) => (f === "all" ? plans.length : plans.filter((p) => p.status === f).length);
  const shown = useMemo(() => {
    const n = norm(q.trim());
    return plans.filter((p) => (filter === "all" || p.status === filter) && (!n || norm(p.name).includes(n) || norm(p.clientName).includes(n)));
  }, [plans, filter, q]);
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "numeric", year: "numeric" });

  return (
    <div className={s.page}>
      <PageHeader
        meta={t("tr.subtitle")}
        title={t("tr.title")}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setDlg("ai")}>
              <XIcon name="sparkle" size={16} />
              {t("tr.list.ai")}
            </Button>
            <Button size="sm" onClick={() => setDlg("create")}>
              <Icon name="plus" size={16} />
              {t("tr.new")}
            </Button>
          </>
        }
      />

      {plans.length === 0 ? (
        <Card>
          <EmptyState
            icon="dumbbell"
            title={t("tr.list.emptyTitle")}
            text={t("tr.list.emptyText")}
            action={
              <Button size="sm" onClick={() => setDlg("create")}>
                {t("tr.new")}
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <StickyGlass className={s.tools}>
            <Tabs
              variant="segmented"
              label={t("tr.list.filter")}
              value={filter}
              onChange={setFilter}
              items={[
                { value: "all", label: t("tr.list.all"), count: count("all") },
                { value: "draft", label: t("tr.status.draft"), count: count("draft") },
                { value: "live", label: t("tr.status.live"), count: count("live") },
                { value: "done", label: t("tr.status.done"), count: count("done") },
              ]}
            />
            <div className={s.search}>
              <Icon name="search" size={16} />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("tr.list.search")} aria-label={t("tr.list.search")} />
            </div>
          </StickyGlass>
          {shown.length === 0 ? (
            <p className={s.none}>{t("tr.list.noMatch")}</p>
          ) : (
            <Card pad={0} className={s.list}>
              <ul>
                {shown.map((p) => (
                  <li key={p.id}>
                    <Link href={`/novy/trener/treningy/${p.id}${preview ? "?preview=1" : ""}`} className={s.row}>
                      <span className={s.main}>
                        <span className={s.name}>{p.name}</span>
                        <span className={s.sub}>
                          {p.clientName} · {date(p.createdAt)}
                        </span>
                      </span>
                      <span className={s.counts}>
                        {tn("tr.list.days", p.dayCount)} · {tn("tr.list.exercises", p.exerciseCount)}
                      </span>
                      <span className={s.progress}>
                        {p.dayCount > 0 && p.status !== "draft" ? <Ticks total={Math.min(p.dayCount, 14)} done={Math.min(p.completedDays, 14)} size="sm" label={t("tr.list.progress", { done: p.completedDays, total: p.dayCount })} /> : null}
                      </span>
                      <span className={s.badge}><Badge tone={p.status === "draft" ? "amber" : "moss"}>{t(`tr.status.${p.status}`)}</Badge></span>
                      <Icon name="chevronRight" size={16} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      <Dialog open={dlg === "create"} onClose={() => setDlg(null)} title={t("tr.new")} closeLabel={t("tr.close")}>
        <CreatePlanForm clients={clients} preview={preview} onCancel={() => setDlg(null)} />
      </Dialog>
      <Dialog open={dlg === "ai"} onClose={() => setDlg(null)} title={t("tr.aiTitle")} closeLabel={t("tr.close")}>
        <AiPlanForm clients={clients} preview={preview} onCancel={() => setDlg(null)} />
      </Dialog>
    </div>
  );
}
