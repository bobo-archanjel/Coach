import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "../safeUser";
import { getMyTrainerBilling } from "@/lib/billing/server";
import { Avatar, ButtonLink, Card, EmptyState, PageHeader, StatusDot, Ticks, type Tone } from "../ui";
import { getTT } from "./_i18n-server";
import { loadPrehlad, type PrehladData } from "./_data/prehlad";
import { BarChart } from "./_ui/BarChart";
import { Stat } from "./_ui/Stat";
import { HighFive } from "./_ui/HighFive";
import { agoLabel, plural } from "./_ui/format";
import { PREVIEW_PREHLAD } from "./_preview/prehlad";
import { IS_DEV_PREVIEW } from "./_preview/shell";
import s from "./prehlad.module.css";
import ui from "./_ui/ui.module.css";

/* Prehľad /novy/trener (pôvodne app/dashboard/page.tsx). Dev náhľad: ?preview=1 (mimo produkcie). */

type AttItem = { key: string; tone: Tone; name: string; sub: string; href: string; action?: React.ReactNode };

export default async function PrehladPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const { preview } = await searchParams;
  const { t, intl } = await getTT();

  let data: PrehladData;
  let planInfo: { limit: number | null; name: string } | null = null;
  if (preview === "1" && IS_DEV_PREVIEW) {
    data = PREVIEW_PREHLAD;
    planInfo = { limit: 10, name: "Starter" };
  } else {
    const {
      data: { user },
    } = await getUser();
    if (!user) redirect("/novy/prihlasenie");
    const supabase = await createClient();
    const [d, billing, tb] = await Promise.all([loadPrehlad(supabase, user.id), getMyTrainerBilling(user.id), getTranslations("billing")]);
    data = d;
    planInfo = billing.state.accessTier ? { limit: billing.state.clientLimit, name: tb(`tiers.${billing.state.accessTier}`) } : null;
  }

  const active = data.roster.filter((c) => c.state === "active");
  const fmt = (k: string, o: Intl.DateTimeFormatOptions) => new Date(`${k}T12:00:00Z`).toLocaleDateString(intl, { ...o, timeZone: "UTC" });
  const start = data.weekStartKey;
  const end = data.weekEndKey;
  const range = start.slice(0, 7) === end.slice(0, 7) ? `${Number(start.slice(8))}.–${fmt(end, { day: "numeric", month: "long" })}` : `${fmt(start, { day: "numeric", month: "short" })} – ${fmt(end, { day: "numeric", month: "short" })}`;

  const diff = data.doneWeek - data.donePrevWeekSoFar;
  const wd = (k: string) => fmt(k, { weekday: "short" }).replace(".", "");
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

  const att = data.attention;
  const items: AttItem[] = [];
  for (const c of att?.late ?? []) items.push({ key: `l${c.id}`, tone: "accent", name: c.name, sub: plural(t, "prehlad.attention.late", c.days, { days: c.days }), href: `/novy/trener/klienti/${c.id}` });
  for (const c of att?.unreadByClient ?? []) items.push({ key: `u${c.id}`, tone: "amber", name: c.name, sub: plural(t, "prehlad.attention.messages", c.count), href: `/novy/trener/spravy?client=${c.id}` });
  for (const a of att?.appointments ?? []) {
    const when = new Date(a.startsAt).toLocaleString(intl, { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bratislava" });
    items.push({ key: `a${a.id}`, tone: "amber", name: a.clientName ?? a.title, sub: t("prehlad.attention.appt", { title: a.title, when }), href: "/novy/trener/kalendar" });
  }
  for (const a of att?.achievements ?? []) items.push({ key: `x${a.id}`, tone: "moss", name: a.clientName, sub: a.text, href: `/novy/trener/klienti/${a.clientId}`, action: <HighFive achievementId={a.id} /> });
  if (att?.newLeads) items.push({ key: "leads", tone: "amber", name: t("prehlad.attention.leads", { count: att.newLeads }), sub: "", href: "/novy/trener/zaujemcovia" });

  const tableRows = active.filter((c) => c.activePlan).slice(0, 6);
  const noClients = data.roster.length === 0;

  return (
    <>
      <PageHeader
        meta={t("prehlad.week", { range })}
        title={t("prehlad.title")}
        actions={
          <ButtonLink size="sm" href="/novy/trener/treningy">
            {t("prehlad.newPlan")}
          </ButtonLink>
        }
      />

      {noClients ? (
        <Card className={s.mid} pad={20}>
          <EmptyState icon="users" title={t("prehlad.empty.title")} text={t("prehlad.empty.text")} action={<ButtonLink size="sm" href="/novy/trener/klienti">{t("prehlad.empty.cta")}</ButtonLink>} />
        </Card>
      ) : (
        <>
          <div className={s.stats}>
            <Stat
              label={t("prehlad.stat.clients")}
              value={String(active.length)}
              sub={planInfo?.limit ? t("prehlad.stat.clientsOf", { limit: planInfo.limit, plan: planInfo.name }) : t("prehlad.stat.clientsPlain")}
            />
            <Stat
              label={t("prehlad.stat.done")}
              value={data.plannedWeek > 0 ? t("prehlad.stat.doneOf", { done: data.doneWeek, planned: data.plannedWeek }) : t("prehlad.stat.donePlain", { done: data.doneWeek })}
              sub={diff > 0 ? t("prehlad.stat.vsUp", { n: diff }) : diff < 0 ? t("prehlad.stat.vsDown", { n: -diff }) : t("prehlad.stat.vsSame")}
              trend={diff > 0 ? "up" : null}
            />
            <Stat
              label={t("prehlad.stat.unread")}
              value={String(data.unreadMessages)}
              sub={data.unreadMessages > 0 ? plural(t, "prehlad.stat.unreadFrom", data.unreadClients) : t("prehlad.stat.unreadNone")}
            />
          </div>

          <div className={s.mid}>
            <Card>
              <div className={s.cardHead}>
                <h2 className={s.cardTitle}>{t("prehlad.chart.title")}</h2>
                <span className={s.cardSub}>{t("prehlad.chart.sub")}</span>
              </div>
              <BarChart
                bars={data.days.map((d) => ({ label: cap(wd(d.key)), value: d.done, compare: d.prev, today: d.key === data.todayKey }))}
                ariaLabel={t("prehlad.chart.aria")}
                legend={{ today: t("prehlad.chart.today"), done: t("prehlad.chart.done"), compare: t("prehlad.chart.compare") }}
              />
            </Card>

            <Card>
              <div className={s.cardHead}>
                <h2 className={s.cardTitle}>{t("prehlad.attention.title")}</h2>
              </div>
              {items.length === 0 ? (
                <p className={s.muted}>{t("prehlad.attention.empty")}</p>
              ) : (
                <ul className={s.att}>
                  {items.slice(0, 6).map((it) => (
                    <li key={it.key}>
                      <div className={s.attRow}>
                        <Avatar name={it.name} size={36} />
                        <Link href={it.href} className={s.attText} style={{ textDecoration: "none" }}>
                          <span className={s.attName}>{it.name}</span>
                          {it.sub && <span className={s.attSub}>{it.sub}</span>}
                        </Link>
                        {it.action ?? <StatusDot tone={it.tone} />}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card className={s.tableCard} pad={20}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>{t("prehlad.table.client")}</th>
                  <th>{t("prehlad.table.plan")}</th>
                  <th className={s.hideMobile}>{t("prehlad.table.week")}</th>
                  <th>{t("prehlad.table.last")}</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map((c) => {
                  const total = c.activePlan?.total ?? 0;
                  const done = Math.min(total, data.weekByClient[c.id] ?? 0);
                  return (
                    <tr key={c.id}>
                      <td>
                        <Link href={`/novy/trener/klienti/${c.id}`} className={s.rowLink}>
                          {c.fullName}
                        </Link>
                      </td>
                      <td>{c.activePlan?.name}</td>
                      <td className={s.hideMobile}>{total > 0 && <Ticks total={total} done={done} size="sm" />}</td>
                      <td className={ui.num}>{agoLabel(t, c.lastWorkoutDays)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p style={{ marginTop: 12 }}>
              <Link href="/novy/trener/klienti" className={s.muted} style={{ color: "var(--accent-ink)", fontWeight: 500 }}>
                {t("prehlad.table.all")}
              </Link>
            </p>
          </Card>
        </>
      )}
    </>
  );
}
